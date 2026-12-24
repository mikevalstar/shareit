import { sharePage } from "@/lib/search";
import { uploadTags } from "@/lib/tags";
import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { apiExpiresAt, apiSlug, freeSlug, httpUrl, isExpired } from "@/lib/api-fields";
import { requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newId, newSlug } from "@/lib/ids";
import { previewImage, queueThumbnail, savedThumbnailPath } from "@/lib/link-thumbnail";
import { directDownload } from "@/lib/download";
import { storedBody } from "@/lib/storage";
import { linkContext, suggestLink } from "@/lib/link-suggestions";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import { readJson } from "@/lib/read-json";
import { track } from "@/lib/track";
import { linkPreview } from "@/lib/link-preview";
import { finishLink, pendingLink, protectEdits, startDraft } from "@/lib/link-background";
import { type LinkRow, Links } from "@/views/pages";

type Shortlink = typeof schema.shortlinks.$inferSelect;

/* Short links live at the site root, so single-segment app routes mounted before
   shortlinkPublic (src/index.tsx) would shadow them. */
const RESERVED_SLUGS = new Set(["admin", "api", "login", "logout", "inbox", "static"]);

async function linkSlugTaken(slug: string, exceptId?: string) {
  if (RESERVED_SLUGS.has(slug.toLowerCase())) return true;
  const row = await db
    .select({ id: schema.shortlinks.id })
    .from(schema.shortlinks)
    .where(eq(schema.shortlinks.slug, slug))
    .get();
  return !!row && row.id !== exceptId;
}

export const shortlinksAdmin = new Hono();

shortlinksAdmin.use("*", requireAuth);

const createSchema = z.object({
  target: httpUrl,
  slug: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/)
    .optional()
    .or(z.literal("")),
  title: z.string().max(200).optional().or(z.literal("")),
  pageTitle: z.string().max(500).optional().or(z.literal("")),
  description: z.string().max(1000).optional().or(z.literal("")),
  image: z.string().url().max(2000).optional().or(z.literal("")),
});

shortlinksAdmin.post("/api/link-suggestions", async (c) => {
  if (c.req.header("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return c.json({ error: "Expected JSON" }, 415);
  }
  const body = await readJson(c, linkContext);
  if ("error" in body) return c.json({ error: body.error }, 400);
  try {
    const token = c.req.header("X-Link-Draft");
    return c.json(
      await (token && z.uuid().safeParse(token).success
        ? startDraft(body.data, token)
        : suggestLink(body.data, c.req.raw.signal)),
    );
  } catch {
    return c.json(
      { error: "Couldn’t generate suggestions. Try again or enter the details yourself." },
      502,
    );
  }
});

shortlinksAdmin.get("/api/link-preview", async (c) => {
  const url = c.req.query("url");
  if (!url) return c.json({ error: "missing url" }, 400);
  const target = httpUrl.safeParse(url);
  if (!target.success) {
    return c.json({ error: "invalid url" }, 400);
  }
  const preview = await linkPreview(target.data, c.req.raw.signal).catch(() => null);
  return preview ? c.json(preview) : c.json({ error: "No preview available" }, 502);
});

shortlinksAdmin.get("/links", async (c) => {
  const pq = readPageQuery(c);
  const {
    total,
    rows: links,
    error,
  } = await sharePage(pq, "links", (ids) =>
    db.select().from(schema.shortlinks).where(inArray(schema.shortlinks.id, ids)).all(),
  );
  const now = new Date();
  const ids = links.map((l) => l.id);
  const stats = await eventStatsForKind("shortlink", ids, now);

  const rows: LinkRow[] = await Promise.all(
    links.map(async (l) => {
      const eventStats = stats.get(l.id);
      return {
        id: l.id,
        slug: l.slug,
        target: l.target,
        title: l.title,
        pageTitle: l.pageTitle,
        description: l.description,
        image: await previewImage(l),
        pending: pendingLink(l.id),
        expiresAt: l.expiresAt,
        createdAt: l.createdAt,
        views: eventStats?.views ?? 0,
        spark: eventStats?.spark ?? [],
      };
    }),
  );

  const meta = buildPageMeta("/admin/links", pq, total, error);
  return c.html(<Links rows={rows} suggestedSlug={newSlug()} now={now} meta={meta} />);
});

shortlinksAdmin.post("/links", async (c) => {
  const form = await c.req.parseBody();
  const parsed = createSchema.safeParse(form);
  if (!parsed.success) return c.text("Invalid input", 400);
  const slug = parsed.data.slug || (await freeSlug(linkSlugTaken));
  if (await linkSlugTaken(slug)) return c.text("Slug is already taken", 409);
  const row = await db
    .insert(schema.shortlinks)
    .values({
      id: newId(),
      slug,
      target: parsed.data.target,
      title: parsed.data.title || null,
      pageTitle: parsed.data.pageTitle || null,
      description: parsed.data.description || null,
      image: parsed.data.image || null,
    })
    .returning()
    .get();
  const fields = new Set<"title" | "description">();
  if (form.generateTitle === "1") fields.add("title");
  if (form.generateDescription === "1") fields.add("description");
  if (fields.size || form.needsPreview === "1") {
    finishLink(
      row,
      fields,
      form.needsPreview === "1",
      typeof form.draftToken === "string" ? form.draftToken : undefined,
    );
  } else void queueThumbnail(row);
  return c.redirect("/admin/links");
});

async function linkById(id: string) {
  return db.select().from(schema.shortlinks).where(eq(schema.shortlinks.id, id)).get();
}

const editFields = z.strictObject({
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(1000).optional(),
});

async function details(row: Shortlink) {
  return {
    id: row.id,
    target: row.target,
    title: row.title,
    pageTitle: row.pageTitle,
    description: row.description,
    image: await previewImage(row),
    pending: pendingLink(row.id),
  };
}

shortlinksAdmin.get("/links/:id/details", async (c) => {
  const row = await linkById(c.req.param("id"));
  c.header("Cache-Control", "no-store");
  return row ? c.json(await details(row)) : c.notFound();
});

shortlinksAdmin.patch("/links/:id/details", async (c) => {
  const body = await readJson(c, editFields);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const row = await linkById(c.req.param("id"));
  if (!row) return c.notFound();
  const { title, description } = body.data;
  if (title === undefined && description === undefined) return c.json(await details(row));
  protectEdits(row.id, body.data);
  const updated = await db
    .update(schema.shortlinks)
    .set({
      title: title === undefined ? undefined : title || null,
      description: description === undefined ? undefined : description || null,
    })
    .where(eq(schema.shortlinks.id, row.id))
    .returning()
    .get();
  return c.json(await details(updated));
});

shortlinksAdmin.post("/links/:id/thumbnail", async (c) => {
  if (c.req.header("X-Requested-With") !== "Shareit") return c.text("Invalid request", 400);
  const row = await linkById(c.req.param("id"));
  if (!row) return c.notFound();
  if (!(await queueThumbnail(row, { refresh: true })))
    return c.json({ error: "Could not capture this page." }, 502);
  return c.json({ ok: true });
});

shortlinksAdmin.get("/links/:id/thumbnail", async (c) => {
  const row = await linkById(c.req.param("id"));
  if (!row) return c.notFound();
  const path = await savedThumbnailPath(row);
  if (!path) return c.notFound();
  return (
    directDownload(c.req.method, path, row.expiresAt, "image/webp") ??
    new Response(storedBody(path), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" },
    })
  );
});

shortlinksAdmin.post("/links/:id/expire", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.shortlinks).where(eq(schema.shortlinks.id, id)).get();
  if (!row) return c.notFound();
  await db
    .update(schema.shortlinks)
    .set({ expiresAt: isExpired(row.expiresAt) ? null : new Date() })
    .where(eq(schema.shortlinks.id, id))
    .run();
  return c.redirect("/admin/links");
});

export const shortlinkPublic = new Hono();

shortlinkPublic.get("/:slug{[a-zA-Z0-9_-]{1,40}}", async (c) => {
  const slug = c.req.param("slug");
  const row = await db
    .select()
    .from(schema.shortlinks)
    .where(
      and(
        eq(schema.shortlinks.slug, slug),
        or(isNull(schema.shortlinks.expiresAt), gt(schema.shortlinks.expiresAt, new Date())),
      ),
    )
    .get();
  if (!row) return c.notFound();
  await track(c, "shortlink", row.id, "visit");
  return c.redirect(row.target, 302);
});

// ─── API (X-Share-Key) ──────────────────────────────────────────────────────
// Contract documented for agents in src/assets/llms/links.txt — keep the two in sync.

export const linkApi = new Hono();

/* title is the owner's label; pageTitle, description, and image describe the target page
   (the admin form fills them from a link preview). */
const apiFields = z.object({
  target: httpUrl.max(4000),
  slug: apiSlug,
  title: z.string().trim().max(200).nullable(),
  pageTitle: z.string().trim().max(500).nullable(),
  description: z.string().trim().max(1000).nullable(),
  image: httpUrl.max(2000).nullable(),
  expiresAt: apiExpiresAt,
});
const apiCreate = apiFields.partial().required({ target: true });
const apiPatch = apiFields.partial();

function linkJson(l: Shortlink) {
  return {
    id: l.id,
    slug: l.slug,
    target: l.target,
    title: l.title,
    pageTitle: l.pageTitle,
    description: l.description,
    image: l.image,
    expiresAt: l.expiresAt?.toISOString() ?? null,
    expired: isExpired(l.expiresAt),
    url: fullUrl("shortlink", l.slug),
    apiUrl: `${siteUrl}/api/links/${l.slug}`,
    createdAt: l.createdAt.toISOString(),
  };
}

const linkBySlug = async (slug: string) =>
  db.select().from(schema.shortlinks).where(eq(schema.shortlinks.slug, slug)).get();

linkApi.get("/links", async (c) => {
  const rows = await db
    .select()
    .from(schema.shortlinks)
    .orderBy(desc(schema.shortlinks.createdAt))
    .all();
  return c.json(rows.map(linkJson));
});

linkApi.post("/links", async (c) => {
  const body = await readJson(c, apiCreate);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  if (d.slug && (await linkSlugTaken(d.slug))) {
    return c.json({ error: `Slug "${d.slug}" is already taken` }, 409);
  }
  const row = await db
    .insert(schema.shortlinks)
    .values({
      id: newId(),
      slug: d.slug ?? (await freeSlug(linkSlugTaken)),
      target: d.target,
      title: d.title || null,
      pageTitle: d.pageTitle || null,
      description: d.description || null,
      image: d.image || null,
      expiresAt: d.expiresAt ? new Date(d.expiresAt) : null,
    })
    .returning()
    .get();
  void queueThumbnail(row);
  await uploadTags(c, "links", row.id);
  return c.json(linkJson(row), 201);
});

linkApi.get("/links/:slug", async (c) => {
  const row = await linkBySlug(c.req.param("slug"));
  return row ? c.json(linkJson(row)) : c.json({ error: "Link not found" }, 404);
});

linkApi.patch("/links/:slug", async (c) => {
  const row = await linkBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Link not found" }, 404);
  const body = await readJson(c, apiPatch);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  const slug = d.slug ?? row.slug;
  if (await linkSlugTaken(slug, row.id))
    return c.json({ error: `Slug "${slug}" is already taken` }, 409);
  protectEdits(row.id, d);
  // undefined keeps the stored value; null or "" clears an optional field.
  const keep = <T,>(next: T | undefined, current: T) =>
    next === undefined ? current : next || null;
  const updated = await db
    .update(schema.shortlinks)
    .set({
      slug,
      target: d.target ?? row.target,
      title: keep(d.title, row.title),
      pageTitle: keep(d.pageTitle, row.pageTitle),
      description: keep(d.description, row.description),
      image: keep(d.image, row.image),
      expiresAt:
        d.expiresAt === undefined ? row.expiresAt : d.expiresAt ? new Date(d.expiresAt) : null,
    })
    .where(eq(schema.shortlinks.id, row.id))
    .returning()
    .get();
  return c.json(linkJson(updated));
});
