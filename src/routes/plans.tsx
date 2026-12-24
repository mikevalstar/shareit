import { putFile, removeFile, storedFile } from "@/lib/storage";
import { sharePage } from "@/lib/search";
import { assign, tagsForRows, tagName, tagList, uploadTags } from "@/lib/tags";

import { join } from "node:path";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newId, newPlanSlug } from "@/lib/ids";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import {
  cleanupPlanState,
  DbError,
  DOC_MAX_BYTES,
  dbRequest,
  listPlanDocs,
  PLAN_DATA_MAX_BYTES,
  planDocStats,
  runDbRequest,
  wipePlanData,
} from "@/lib/plan-data";
import {
  dataTokenExpiry,
  type PasswordChange,
  passwordChange,
  planDataToken,
  planUnlockExpiry,
  preparePassword,
  unlockPlan,
} from "@/lib/plan-password";
import { planStream, revokeStreams } from "@/lib/plan-stream";
import { hasShareKey } from "@/lib/share-key";
import { clearThumbnail, warmThumbnail } from "@/lib/thumbnail-cache";
import { trustedClient, track } from "@/lib/track";
import { type PlanRow, Plans } from "@/views/pages";
import { PlanData, PlanGate } from "@/views/pages/plans";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
const PLAN_DIR = join(process.env.INBOX_DIR ?? join(UPLOAD_DIR, "inbox"), "plans");
const MAX_BYTES = Number.parseInt(process.env.PLAN_MAX_BYTES ?? "", 10) || 5 * 1024 * 1024;
const PLAN_SLUG = /^[23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;
const RUNTIME_JS = await Bun.file(new URL("../assets/plan-runtime.js", import.meta.url)).text();

/* The runtime goes first in <head> so `claude` exists before any of the page's own scripts. */
function injectRuntime(html: string, config: { api: string; token: string }) {
  const json = JSON.stringify(config).replaceAll("<", "\\u003c");
  const script = `<script>${RUNTIME_JS.replace("__SHAREIT_PLAN__", () => json)}</script>`;
  const anchor =
    /<head(?:\s[^>]*)?>/i.exec(html) ??
    /<html(?:\s[^>]*)?>/i.exec(html) ??
    /<!doctype[^>]*>/i.exec(html);
  const at = anchor ? anchor.index + anchor[0].length : 0;
  return html.slice(0, at) + script + html.slice(at);
}

function titleFromHtml(html: string, slug: string): string {
  const match = html.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i);
  const title = match?.[1]
    ?.replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return title ? title.slice(0, 160) : `Plan ${slug}`;
}

function slugFromFilename(filename: string): string | null {
  if (!filename.endsWith(".html")) return null;
  const slug = filename.slice(0, -5);
  return PLAN_SLUG.test(slug) ? slug : null;
}

const invalidOptions =
  "Optional tags (up to 32 names of 1–64 characters), dynamic: true|false, plus at most one of: a nonblank, single-line password up to 256 characters, password: null, or generatePassword: true";

const planTags = tagList.optional();
function planOptions(
  raw: unknown,
): { dynamic?: boolean; tags?: string[]; change?: PasswordChange } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { dynamic, tags, ...rest } = raw as Record<string, unknown>;
  if (dynamic !== undefined && typeof dynamic !== "boolean") return null;
  const parsed = planTags.safeParse(tags);
  if (!parsed.success) return null;
  const options = { dynamic, tags: parsed.data };
  if (Object.keys(rest).length === 0) return options;
  const change = passwordChange.safeParse(rest);
  return change.success ? { ...options, change: change.data } : null;
}

const dataUrl = (slug: string) => `${siteUrl}/p/${slug}/api`;

async function readPlanBody(c: Context, creating = false) {
  const declaredLength = Number.parseInt(c.req.header("content-length") ?? "0", 10);
  const json =
    creating &&
    c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
  if (declaredLength > (json ? MAX_BYTES * 6 + 4096 : MAX_BYTES))
    return { error: "Plan exceeds the upload limit", status: 413 as const };

  let options: ReturnType<typeof planOptions> = {};
  let bytes: Uint8Array;
  if (json) {
    const payload = await c.req.json().catch(() => null);
    if (
      !payload ||
      typeof payload !== "object" ||
      !("html" in payload) ||
      typeof payload.html !== "string"
    )
      return { error: "Expected an HTML string", status: 400 as const };
    const { html, ...rest } = payload;
    options = planOptions(rest);
    if (!options) return { error: invalidOptions, status: 400 as const };
    bytes = new TextEncoder().encode(html);
  } else {
    bytes = new Uint8Array(await c.req.arrayBuffer());
  }
  if (bytes.byteLength === 0) return { error: "HTML body is empty", status: 400 as const };
  if (bytes.byteLength > MAX_BYTES) {
    return { error: "Plan exceeds the upload limit", status: 413 as const };
  }
  return { bytes, options, html: new TextDecoder().decode(bytes) };
}

export const planApi = new Hono();

async function listPlans(c: Context, filters: { from?: string; to?: string; tag?: string } = {}) {
  const pq = readPageQuery(c);
  const { from, to, tag } = filters;
  const { title, slug, updatedAt } = schema.plans;
  const where = and(
    pq.q
      ? sql`(instr(lower(${title}), lower(${pq.q})) > 0 or instr(lower(${slug}), lower(${pq.q})) > 0)`
      : undefined,
    tag
      ? sql`exists (select 1 from resource_tags where kind='plans' and resource=${schema.plans.id} and tag=${tag} and source!='dismissed')`
      : undefined,
    from ? gte(updatedAt, new Date(from)) : undefined,
    to ? lt(updatedAt, new Date(Date.parse(to) + 86400000)) : undefined,
  );
  const total =
    (
      await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.plans)
        .where(where)
        .get()
    )?.n ?? 0;
  const all = await db
    .select()
    .from(schema.plans)
    .where(where)
    .orderBy(desc(schema.plans.updatedAt), desc(schema.plans.id))
    .limit(pq.limit)
    .offset(pq.offset)
    .all();
  return { pq, total, all };
}

const planFilters = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  tag: tagName.optional(),
  page: z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.number().max(2147483647))
    .optional(),
});

planApi.get("/plans", async (c) => {
  c.header("Cache-Control", "no-store");
  const filters = planFilters.safeParse(c.req.query());
  if (
    !filters.success ||
    (filters.data.from && filters.data.to && filters.data.from > filters.data.to)
  )
    return c.json(
      { error: "Expected a positive page, a tag or an ordered YYYY-MM-DD date range" },
      400,
    );
  const { pq, total, all } = await listPlans(c, filters.data);
  const labels = await tagsForRows(all);
  return c.json({
    page: pq.page,
    pageSize: pq.limit,
    total,
    plans: all.map(({ slug, title, size, id, dynamic, passwordHash, createdAt, updatedAt }) => ({
      slug,
      title,
      size,
      tags: (labels.get("plans:" + id) ?? []).map((t) => t.tag),
      dynamic,
      passwordProtected: !!passwordHash,
      createdAt,
      updatedAt,
      url: fullUrl("plan", slug),
      updateUrl: `${siteUrl}/api/plans/${slug}.html`,
    })),
  });
});

planApi.get("/plans/:filename", async (c) => {
  c.header("Cache-Control", "no-store");
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.json({ error: "Invalid plan filename" }, 400);
  const row = await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get();
  if (!row || !(await storedFile(row.storagePath).exists()))
    return c.json({ error: "Plan not found" }, 404);
  c.header("Content-Disposition", `attachment; filename="${slug}.html"`);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Type", "application/octet-stream");
  return c.body(storedFile(row.storagePath).stream());
});

planApi.post("/plans", async (c) => {
  const body = await readPlanBody(c, true);
  if ("error" in body) return c.json({ error: body.error }, body.status);

  const { passwordHash, generatedPassword } = await preparePassword(
    body.options.change ?? { password: null },
  );
  let slug = newPlanSlug();
  while (await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get()) {
    slug = newPlanSlug();
  }

  const id = newId();
  const storagePath = join(PLAN_DIR, `${slug}.html`);
  await putFile(storagePath, body.bytes);
  await db
    .insert(schema.plans)
    .values({
      id,
      slug,
      title: titleFromHtml(body.html, slug),

      size: body.bytes.byteLength,
      storagePath,
      dataSecret: body.options.dynamic ? newId() : null,
      passwordHash,
      dynamic: body.options.dynamic ?? false,
    })
    .run();

  warmThumbnail("plan", id);
  if (body.options.tags) await assign("plans", id, body.options.tags, "agent");
  await uploadTags(c, "plans", id);
  const url = fullUrl("plan", slug);
  c.header("Cache-Control", "no-store");
  return c.json(
    {
      slug,
      url,
      passwordProtected: !!passwordHash,
      generatedPassword,
      updateUrl: `${siteUrl}/api/plans/${slug}.html`,
      dynamic: body.options.dynamic ?? false,
      dataUrl: body.options.dynamic ? dataUrl(slug) : undefined,
    },
    201,
  );
});

planApi.put("/plans/:filename", async (c) => {
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.json({ error: "Plan URL must end in a valid .html slug" }, 400);

  const row = await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get();
  if (!row) return c.json({ error: "Plan not found" }, 404);

  const body = await readPlanBody(c);
  if ("error" in body) return c.json({ error: body.error }, body.status);

  await putFile(row.storagePath, body.bytes);
  await db
    .update(schema.plans)
    .set({
      title: titleFromHtml(body.html, slug),
      size: body.bytes.byteLength,
      updatedAt: new Date(),
    })
    .where(eq(schema.plans.id, row.id))
    .run();

  warmThumbnail("plan", row.id);
  return c.json({ slug, url: fullUrl("plan", slug), updated: true });
});

planApi.patch("/plans/:filename", async (c) => {
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.json({ error: "Invalid plan filename" }, 400);
  const options = planOptions(await c.req.json().catch(() => null));
  if (
    !options ||
    (options.dynamic === undefined && options.tags === undefined && !options.change)
  ) {
    return c.json({ error: invalidOptions }, 400);
  }
  const { passwordHash, generatedPassword } = options.change
    ? await preparePassword(options.change)
    : { passwordHash: undefined, generatedPassword: undefined };
  const accessChanged = options.dynamic !== undefined || !!options.change;
  const result = !accessChanged
    ? await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get()
    : await db
        .update(schema.plans)
        .set({
          passwordHash,
          dynamic: options.dynamic,

          dataSecret: accessChanged ? newId() : undefined,
        })
        .where(eq(schema.plans.slug, slug))
        .returning({
          id: schema.plans.id,
          passwordHash: schema.plans.passwordHash,
          dynamic: schema.plans.dynamic,
        })
        .get();
  if (!result) return c.json({ error: "Plan not found" }, 404);
  if (accessChanged) revokeStreams(result.id);
  if (passwordHash) await clearThumbnail("plan", result.id);
  if (options.change) warmThumbnail("plan", result.id);
  if (options.tags) await assign("plans", result.id, options.tags, "agent", true);
  c.header("Cache-Control", "no-store");
  return c.json({
    slug,
    url: fullUrl("plan", slug),
    passwordProtected: !!result.passwordHash,
    generatedPassword,
    dynamic: result.dynamic,
    dataUrl: result.dynamic ? dataUrl(slug) : undefined,
  });
});

export const plansAdmin = new Hono();
plansAdmin.use("*", requireAuth);

plansAdmin.get("/plans", async (c) => {
  c.header("Cache-Control", "no-store");
  const pq = readPageQuery(c);
  const {
    total,
    rows: all,
    error,
  } = await sharePage(pq, "plans", (ids) =>
    db.select().from(schema.plans).where(inArray(schema.plans.id, ids)).all(),
  );
  const now = new Date();
  const stats = await eventStatsForKind(
    "plan",
    all.map((plan) => plan.id),
    now,
  );
  const rows: PlanRow[] = all.map(
    ({ passwordHash, id, slug, title, size, dynamic, createdAt, updatedAt }) => ({
      id,
      slug,
      title,
      size,
      dynamic,
      createdAt,
      updatedAt,
      passwordProtected: !!passwordHash,
      views: stats.get(id)?.views ?? 0,
      spark: stats.get(id)?.spark ?? [],
    }),
  );
  const meta = buildPageMeta("/admin/plans", pq, total, error);
  return c.html(<Plans rows={rows} maxBytes={MAX_BYTES} now={now} meta={meta} />);
});

plansAdmin.post("/plans/:id/password", async (c) => {
  const form = await c.req.parseBody();
  const change = passwordChange.safeParse({
    password: form.remove === "yes" ? null : form.password,
  });
  if (!change.success) return c.text("Use a nonblank password of up to 256 characters.", 400);
  const { passwordHash } = await preparePassword(change.data);
  const result = await db
    .update(schema.plans)
    .set({ passwordHash, dataSecret: newId() })
    .where(eq(schema.plans.id, c.req.param("id")))
    .returning({ id: schema.plans.id })
    .get();
  if (!result) return c.notFound();
  revokeStreams(result.id);
  if (passwordHash) await clearThumbnail("plan", result.id);
  warmThumbnail("plan", result.id);
  return c.redirect("/admin/plans", 303);
});

plansAdmin.post("/plans/:id/dynamic", async (c) => {
  const form = await c.req.parseBody();
  const result = await db
    .update(schema.plans)
    .set({ dynamic: form.dynamic === "on", dataSecret: newId() })
    .where(eq(schema.plans.id, c.req.param("id")))
    .returning({ id: schema.plans.id })
    .get();
  if (!result) return c.notFound();
  revokeStreams(result.id);
  return c.redirect("/admin/plans", 303);
});

plansAdmin.get("/plans/:id/data", async (c) => {
  const plan = await db
    .select()
    .from(schema.plans)
    .where(eq(schema.plans.id, c.req.param("id")))
    .get();
  if (!plan) return c.notFound();
  c.header("Cache-Control", "no-store");
  const pq = readPageQuery(c);
  const { total, used } = await planDocStats(plan.id);
  const meta = buildPageMeta(`/admin/plans/${plan.id}/data`, pq, total);
  return c.html(
    <PlanData
      plan={plan}
      total={total}
      used={used}
      meta={meta}
      docs={await listPlanDocs(plan.id, pq.limit, pq.offset)}
      maxBytes={PLAN_DATA_MAX_BYTES}
    />,
  );
});

plansAdmin.post("/plans/:id/data/wipe", async (c) => {
  const id = c.req.param("id");
  await wipePlanData(id);
  return c.redirect(`/admin/plans/${id}/data`, 303);
});

plansAdmin.post("/plans/:id/delete", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.plans).where(eq(schema.plans.id, id)).get();
  if (!row) return c.notFound();

  await db.transaction(async (tx) => {
    await tx
      .delete(schema.events)
      .where(and(eq(schema.events.kind, "plan"), eq(schema.events.resourceId, row.id)))
      .run();
    await tx.delete(schema.plans).where(eq(schema.plans.id, row.id)).run();
  });
  revokeStreams(id);
  cleanupPlanState(id);
  await clearThumbnail("plan", id);
  await removeFile(row.storagePath);
  return c.redirect("/admin/plans");
});

export const planPublic = new Hono();

// Count failures across slugs so switching targets never resets the budget.
const failures = new Map<string, number>();
setInterval(() => failures.clear(), 60_000).unref();
const guardPlanAccess: MiddlewareHandler = async (c, next) => {
  const client = trustedClient(c);
  const unlock = c.req.method === "POST" && !!c.req.param("filename");
  const key = `${unlock ? "unlock" : "access"}:${client}`;
  const limit = unlock ? 12 : 60;
  const count = failures.get(key) ?? 0;
  if (count >= limit || (!count && failures.size >= 10000)) {
    if ((await hasShareKey(c.req.header("x-share-key"))) && !unlock) return next();
    return dbFail(
      c,
      new DbError("resource_exhausted", "Too many failed attempts. Try again in a minute."),
    );
  }
  // Reserve expensive password checks while Argon2 is running.
  if (unlock) failures.set(key, count + 1);
  await next();
  const failed =
    c.res.status === 404 || (c.res.status === 401 && (unlock || !c.req.param("filename")));
  if (failed && !unlock) failures.set(key, (failures.get(key) ?? 0) + 1);
  if (!failed && unlock) failures.set(key, Math.max(0, (failures.get(key) ?? 1) - 1));
};

planPublic.on(
  ["GET", "POST"],
  "/p/:filename",
  guardPlanAccess,
  bodyLimit({ maxSize: 8192 }),
  async (c) => {
    const slug = slugFromFilename(c.req.param("filename"));
    if (!slug) return c.notFound();
    const row = await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get();
    if (!row) return c.notFound();
    const path = `/p/${slug}.html`;
    c.header("Cache-Control", "private, no-store");
    if (c.req.method === "POST") {
      if (!row.passwordHash || (await unlockPlan(c, slug, row.passwordHash)))
        return c.redirect(path, 303);
      return c.html(<PlanGate path={path} error />, 401);
    }
    const expiry = row.passwordHash ? await planUnlockExpiry(c, slug, row.passwordHash) : undefined;
    if (expiry === 0) {
      return c.html(<PlanGate path={path} />, 401);
    }
    const file = storedFile(row.storagePath);
    if (!(await file.exists())) return c.notFound();

    await track(c, "plan", row.id, "view");
    c.header("Content-Type", "text/html; charset=utf-8");
    c.header("Content-Disposition", `inline; filename="${slug}.html"`);

    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    // Dynamic pages are self-contained. Only allow connections to this plan's RPC and stream.
    const api = dataUrl(slug);
    const policy = row.dynamic
      ? `img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; connect-src ${api} ${api}/events; frame-ancestors 'none'`
      : "img-src data: blob: https:; media-src data: blob: https:; style-src 'unsafe-inline' https:; script-src 'unsafe-inline' 'unsafe-eval' https:; font-src data: https:; frame-src https:; connect-src https:";
    c.header(
      "Content-Security-Policy",
      `sandbox allow-scripts allow-popups; default-src 'none'; ${policy}; form-action 'none'; base-uri 'none'`,
    );
    if (!row.dynamic) return c.body(file.stream());
    return c.body(injectRuntime(await file.text(), { api, token: planDataToken(row, expiry) }));
  },
);

// Opaque sandbox origins serialize as "null". Never use cookies here.
const dataCors = cors({
  origin: "null",
  allowHeaders: ["Authorization", "Content-Type"],
  allowMethods: ["GET", "POST"],
  maxAge: 600,
});
planPublic.use("/p/:slug/api/*", dataCors, guardPlanAccess, async (c, next) => {
  if (c.req.method === "POST") {
    const plan = await dataPlan(c);
    if (plan.error) return plan.error;
  }
  return next();
});

const dbStatus = {
  invalid_argument: 400,
  quota_exceeded: 413,
  resource_exhausted: 429,
  unavailable: 503,
} as const;

function dbFail(c: Context, error: DbError) {
  c.header("Cache-Control", "no-store");
  return c.json({ error: { code: error.code, message: error.message } }, dbStatus[error.code]);
}

async function dataPlan(c: Context) {
  c.header("Cache-Control", "no-store");
  const slug = c.req.param("slug") ?? "";
  const auth = c.req.header("authorization");
  const agent = await hasShareKey(c.req.header("x-share-key"));
  const row =
    (agent || auth) && PLAN_SLUG.test(slug)
      ? await db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get()
      : undefined;
  const expiry = row?.dynamic && (agent ? Date.now() + 12 * 3600_000 : dataTokenExpiry(row, auth));
  if (!row || !expiry)
    return {
      error: c.json(
        { error: { code: "permission_denied", message: "Reload the plan to regain access" } },
        401,
      ),
    };
  return { row, expiry };
}

planPublic.post(
  "/p/:slug/api",
  bodyLimit({
    maxSize: DOC_MAX_BYTES * 2,
    onError: (c) => dbFail(c, new DbError("invalid_argument", "Request body too large")),
  }),
  async (c) => {
    const text = await c.req.text();
    // A slow body may still be arriving when an admin revokes access.
    const plan = await dataPlan(c);
    if (plan.error) return plan.error;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return dbFail(c, new DbError("invalid_argument", "Request body is not JSON"));
    }
    const request = dbRequest.safeParse(raw);
    if (!request.success) {
      const issue = request.error.issues[0];
      const message = issue
        ? `${issue.path.join(".") || "request"}: ${issue.message}`
        : "Bad request";
      return dbFail(c, new DbError("invalid_argument", message));
    }
    try {
      c.header("Cache-Control", "no-store");
      return c.json(await runDbRequest(plan.row.id, trustedClient(c), request.data));
    } catch (error) {
      if (error instanceof DbError) return dbFail(c, error);
      throw error;
    }
  },
);

planPublic.get("/p/:slug/api/events", async (c) => {
  const plan = await dataPlan(c);
  if (plan.error) return plan.error;
  const stream = planStream(plan.row.id, plan.expiry, c.req.raw.signal);
  if (!stream) return dbFail(c, new DbError("resource_exhausted", "Too many event streams"));
  c.header("Content-Type", "text/event-stream");
  c.header("X-Accel-Buffering", "no");
  return c.body(stream);
});
