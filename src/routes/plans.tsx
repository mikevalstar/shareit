import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newId, newPlanSlug } from "@/lib/ids";
import { buildPageMeta, likePattern, readPageQuery } from "@/lib/pagination";
import {
  hasPlanAccess,
  type PasswordChange,
  passwordChange,
  preparePassword,
  unlockPlan,
} from "@/lib/plan-password";
import { getOrCreateShareKey, regenerateShareKey } from "@/lib/share-key";
import { track } from "@/lib/track";
import { type PlanRow, Plans } from "@/views/pages";
import { PlanGate } from "@/views/pages/plans";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
const PLAN_DIR = join(process.env.INBOX_DIR ?? join(UPLOAD_DIR, "inbox"), "plans");
const MAX_BYTES = Number.parseInt(process.env.PLAN_MAX_BYTES ?? "", 10) || 5 * 1024 * 1024;
const PLAN_SLUG = /^[23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;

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

const invalidPassword =
  "Provide a nonblank, single-line password up to 256 characters, password: null, or generatePassword: true";

async function readPlanBody(c: Context, creating = false) {
  const declaredLength = Number.parseInt(c.req.header("content-length") ?? "0", 10);
  const json =
    creating &&
    c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
  if (declaredLength > (json ? MAX_BYTES * 6 + 4096 : MAX_BYTES))
    return { error: "Plan exceeds the upload limit", status: 413 as const };

  let change: PasswordChange | undefined;
  let bytes: Uint8Array;
  if (json) {
    const payload = await c.req.json().catch(() => null);
    if (typeof payload?.html !== "string")
      return { error: "Expected an HTML string", status: 400 as const };
    const { html, ...options } = payload;
    const parsed = passwordChange.safeParse(options);
    if (!parsed.success) return { error: invalidPassword, status: 400 as const };
    change = parsed.data;
    bytes = new TextEncoder().encode(html);
  } else {
    bytes = new Uint8Array(await c.req.arrayBuffer());
  }
  if (bytes.byteLength === 0) return { error: "HTML body is empty", status: 400 as const };
  if (bytes.byteLength > MAX_BYTES) {
    return { error: "Plan exceeds the upload limit", status: 413 as const };
  }
  return { bytes, change, html: new TextDecoder().decode(bytes) };
}

export const planApi = new Hono();

planApi.post("/plans", async (c) => {
  const body = await readPlanBody(c, true);
  if ("error" in body) return c.json({ error: body.error }, body.status);

  const { passwordHash, generatedPassword } = await preparePassword(
    body.change ?? { password: null },
  );
  let slug = newPlanSlug();
  while (db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get()) {
    slug = newPlanSlug();
  }

  const id = newId();
  const storagePath = join(PLAN_DIR, `${slug}.html`);
  await mkdir(PLAN_DIR, { recursive: true });
  await Bun.write(storagePath, body.bytes);
  db.insert(schema.plans)
    .values({
      id,
      slug,
      title: titleFromHtml(body.html, slug),
      size: body.bytes.byteLength,
      storagePath,
      passwordHash,
    })
    .run();

  const url = fullUrl("plan", slug);
  c.header("Cache-Control", "no-store");
  return c.json(
    {
      slug,
      url,
      passwordProtected: !!passwordHash,
      generatedPassword,
      updateUrl: `${siteUrl}/api/plans/${slug}.html`,
    },
    201,
  );
});

planApi.put("/plans/:filename", async (c) => {
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.json({ error: "Plan URL must end in a valid .html slug" }, 400);

  const row = db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get();
  if (!row) return c.json({ error: "Plan not found" }, 404);

  const body = await readPlanBody(c);
  if ("error" in body) return c.json({ error: body.error }, body.status);

  await mkdir(PLAN_DIR, { recursive: true });
  await Bun.write(row.storagePath, body.bytes);
  db.update(schema.plans)
    .set({
      title: titleFromHtml(body.html, slug),
      size: body.bytes.byteLength,
      updatedAt: new Date(),
    })
    .where(eq(schema.plans.id, row.id))
    .run();

  return c.json({ slug, url: fullUrl("plan", slug), updated: true });
});

planApi.patch("/plans/:filename", async (c) => {
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.json({ error: "Invalid plan filename" }, 400);
  const change = passwordChange.safeParse(await c.req.json().catch(() => null));
  if (!change.success) return c.json({ error: invalidPassword }, 400);
  const { passwordHash, generatedPassword } = await preparePassword(change.data);
  const result = db
    .update(schema.plans)
    .set({ passwordHash })
    .where(eq(schema.plans.slug, slug))
    .returning({ id: schema.plans.id })
    .get();
  if (!result) return c.json({ error: "Plan not found" }, 404);
  c.header("Cache-Control", "no-store");
  return c.json({
    slug,
    url: fullUrl("plan", slug),
    passwordProtected: !!passwordHash,
    generatedPassword,
  });
});

export const plansAdmin = new Hono();
plansAdmin.use("*", requireAuth);

plansAdmin.get("/plans", (c) => {
  c.header("Cache-Control", "no-store");
  const pq = readPageQuery(c);
  const where = pq.q
    ? or(like(schema.plans.slug, likePattern(pq.q)), like(schema.plans.title, likePattern(pq.q)))
    : undefined;
  const total =
    db.select({ n: sql<number>`count(*)` }).from(schema.plans).where(where).get()?.n ?? 0;
  const all = db
    .select()
    .from(schema.plans)
    .where(where)
    .orderBy(desc(schema.plans.updatedAt))
    .limit(pq.limit)
    .offset(pq.offset)
    .all();
  const now = new Date();
  const stats = eventStatsForKind(
    "plan",
    all.map((plan) => plan.id),
    now,
  );
  const rows: PlanRow[] = all.map(({ passwordHash, ...plan }) => ({
    ...plan,
    passwordProtected: !!passwordHash,
    views: stats.get(plan.id)?.views ?? 0,
    spark: stats.get(plan.id)?.spark ?? [],
  }));
  const meta = buildPageMeta("/admin/plans", pq, total);
  return c.html(
    <Plans
      rows={rows}
      uploadKey={getOrCreateShareKey()}
      maxBytes={MAX_BYTES}
      now={now}
      meta={meta}
    />,
  );
});

plansAdmin.post("/plans/key/regenerate", (c) => {
  regenerateShareKey();
  return c.redirect("/admin/plans");
});

plansAdmin.post("/plans/:id/password", async (c) => {
  const form = await c.req.parseBody();
  const change = passwordChange.safeParse({
    password: form.remove === "yes" ? null : form.password,
  });
  if (!change.success) return c.text("Use a nonblank password of up to 256 characters.", 400);
  const { passwordHash } = await preparePassword(change.data);
  const result = db
    .update(schema.plans)
    .set({ passwordHash })
    .where(eq(schema.plans.id, c.req.param("id")))
    .returning({ id: schema.plans.id })
    .get();
  if (!result) return c.notFound();
  return c.redirect("/admin/plans", 303);
});

plansAdmin.post("/plans/:id/delete", async (c) => {
  const id = c.req.param("id");
  const row = db.select().from(schema.plans).where(eq(schema.plans.id, id)).get();
  if (!row) return c.notFound();

  db.transaction((tx) => {
    tx.delete(schema.events)
      .where(and(eq(schema.events.kind, "plan"), eq(schema.events.resourceId, row.id)))
      .run();
    tx.delete(schema.plans).where(eq(schema.plans.id, row.id)).run();
  });
  await rm(row.storagePath, { force: true });
  return c.redirect("/admin/plans");
});

export const planPublic = new Hono();

planPublic.on(["GET", "POST"], "/p/:filename", async (c) => {
  const slug = slugFromFilename(c.req.param("filename"));
  if (!slug) return c.notFound();
  const row = db.select().from(schema.plans).where(eq(schema.plans.slug, slug)).get();
  if (!row) return c.notFound();
  const path = `/p/${slug}.html`;
  c.header("Cache-Control", "private, no-store");
  if (c.req.method === "POST") {
    if (!row.passwordHash || (await unlockPlan(c, slug, row.passwordHash)))
      return c.redirect(path, 303);
    return c.html(<PlanGate path={path} error />, 401);
  }
  if (row.passwordHash && !(await hasPlanAccess(c, slug, row.passwordHash))) {
    return c.html(<PlanGate path={path} />, 401);
  }
  const file = Bun.file(row.storagePath);
  if (!(await file.exists())) return c.notFound();

  track(c, "plan", row.id, "view");
  c.header("Content-Type", "text/html; charset=utf-8");
  c.header("Content-Disposition", `inline; filename="${slug}.html"`);

  c.header("X-Content-Type-Options", "nosniff");
  c.header(
    "Content-Security-Policy",
    "sandbox allow-scripts allow-popups; default-src 'none'; img-src data: blob: https:; media-src data: blob: https:; style-src 'unsafe-inline' https:; script-src 'unsafe-inline' 'unsafe-eval' https:; font-src data: https:; frame-src https:; connect-src https:; form-action 'none'; base-uri 'none'",
  );
  return c.body(file.stream());
});
