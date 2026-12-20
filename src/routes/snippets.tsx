import { uploadTags } from "@/lib/tags";
import { and, asc, desc, eq, gt, inArray, isNull, like, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { apiExpiresAt, apiSlug, freeSlug, isExpired } from "@/lib/api-fields";
import { isAuthed, requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newId } from "@/lib/ids";
import { renderSnippetCard } from "@/lib/og-image";
import { buildPageMeta, likePattern, readPageQuery } from "@/lib/pagination";
import { readJson } from "@/lib/read-json";
import { snippetContext, suggestSnippet } from "@/lib/snippet-suggestions";
import { track } from "@/lib/track";
import { NewSnippet, type SnippetRow, Snippets, SnippetView } from "@/views/pages";
import { renderSnippetFiles } from "@/views/pages/snippet-view";

type Snippet = typeof schema.snippets.$inferSelect;
type SnippetFileInput = { filename: string; language: string | null; content: string };
type SnippetInput = {
  slug: string;
  title: string | null;
  description: string | null;
  expiresAt: Date | null;
  files: SnippetFileInput[];
};

function snippetSlugTaken(slug: string, exceptId?: string) {
  const row = db
    .select({ id: schema.snippets.id })
    .from(schema.snippets)
    .where(eq(schema.snippets.slug, slug))
    .get();
  return !!row && row.id !== exceptId;
}

/* Creates the snippet when id is omitted; otherwise rewrites it and replaces its file list. */
function saveSnippet(input: SnippetInput, id = newId()): string {
  const { files, ...fields } = input;
  db.transaction((tx) => {
    tx.insert(schema.snippets)
      .values({ id, ...fields })
      .onConflictDoUpdate({ target: schema.snippets.id, set: fields })
      .run();
    tx.delete(schema.snippetFiles).where(eq(schema.snippetFiles.snippetId, id)).run();
    files.forEach((f, position) => {
      tx.insert(schema.snippetFiles)
        .values({ id: newId(), snippetId: id, ...f, position })
        .run();
    });
  });
  return id;
}

const loadSnippetFiles = (snippetId: string) =>
  db
    .select()
    .from(schema.snippetFiles)
    .where(eq(schema.snippetFiles.snippetId, snippetId))
    .orderBy(asc(schema.snippetFiles.position))
    .all();

export const snippetsAdmin = new Hono();
snippetsAdmin.use("*", requireAuth);

const slugSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,40}$/)
  .optional()
  .or(z.literal(""));

snippetsAdmin.get("/snippets", (c) => {
  const pq = readPageQuery(c);
  const where = pq.q
    ? or(
        like(schema.snippets.slug, likePattern(pq.q)),
        like(schema.snippets.title, likePattern(pq.q)),
        like(schema.snippets.description, likePattern(pq.q)),
      )
    : undefined;

  const total =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.snippets)
      .where(where)
      .get()?.n ?? 0;

  const all = db
    .select()
    .from(schema.snippets)
    .where(where)
    .orderBy(desc(schema.snippets.createdAt))
    .limit(pq.limit)
    .offset(pq.offset)
    .all();

  const now = new Date();
  const ids = all.map((s) => s.id);

  const fileCounts = ids.length
    ? db
        .select({
          snippetId: schema.snippetFiles.snippetId,
          n: sql<number>`count(*)`,
        })
        .from(schema.snippetFiles)
        .where(inArray(schema.snippetFiles.snippetId, ids))
        .groupBy(schema.snippetFiles.snippetId)
        .all()
    : [];
  const countBySnippet = new Map(fileCounts.map((f) => [f.snippetId, f.n]));

  const stats = eventStatsForKind("snippet", ids, now);

  const rows: SnippetRow[] = all.map((s) => {
    const eventStats = stats.get(s.id);
    return {
      id: s.id,
      slug: s.slug,
      title: s.title,
      fileCount: countBySnippet.get(s.id) ?? 0,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
      views: eventStats?.views ?? 0,
      spark: eventStats?.spark ?? [],
    };
  });

  const meta = buildPageMeta("/admin/snippets", pq, total);
  return c.html(<Snippets rows={rows} now={now} meta={meta} />);
});

snippetsAdmin.post("/api/snippet-suggestions", async (c) => {
  const body = await readJson(c, snippetContext);
  if ("error" in body) return c.json({ error: body.error }, 400);
  try {
    return c.json(await suggestSnippet(body.data, c.req.raw.signal, snippetSlugTaken));
  } catch {
    return c.json({ error: "Couldn’t generate snippet suggestions." }, 502);
  }
});

snippetsAdmin.get("/new/snippet", (c) => c.html(<NewSnippet />));

snippetsAdmin.post("/new/snippet", async (c) => {
  const form = await c.req.parseBody({ all: true });
  const slugCheck = slugSchema.safeParse(form.slug);
  if (!slugCheck.success) return c.text("Invalid slug", 400);

  const title = typeof form.title === "string" ? form.title : "";
  const description = typeof form.description === "string" ? form.description : "";

  const indices = new Set<number>();
  for (const key of Object.keys(form)) {
    const m = key.match(/^files\[(\d+)]\[(filename|language|content)]$/);
    if (m) indices.add(Number(m[1]));
  }
  const entries: SnippetFileInput[] = [];
  for (const i of [...indices].sort((a, b) => a - b)) {
    const get = (k: string) => {
      const v = form[`files[${i}][${k}]`];
      return typeof v === "string" ? v : "";
    };
    const content = get("content");
    if (!content.trim()) continue;
    entries.push({
      filename: get("filename") || `file-${i + 1}.txt`,
      language: get("language") || null,
      content,
    });
  }
  if (entries.length === 0) return c.text("Need at least one file with content", 400);

  const slug = slugCheck.data || freeSlug(snippetSlugTaken);
  if (snippetSlugTaken(slug)) return c.text("Slug is already taken", 409);
  saveSnippet({
    slug,
    title: title || null,
    description: description || null,
    expiresAt: null,
    files: entries,
  });
  return c.redirect(`/s/${slug}`);
});

snippetsAdmin.post("/snippets/:id/expire", (c) => {
  const id = c.req.param("id");
  const row = db.select().from(schema.snippets).where(eq(schema.snippets.id, id)).get();
  if (!row) return c.notFound();
  db.update(schema.snippets)
    .set({ expiresAt: isExpired(row.expiresAt) ? null : new Date() })
    .where(eq(schema.snippets.id, id))
    .run();
  return c.redirect("/admin/snippets");
});

export const snippetPublic = new Hono();

function liveSnippet(slug: string) {
  return db
    .select()
    .from(schema.snippets)
    .where(
      and(
        eq(schema.snippets.slug, slug),
        or(isNull(schema.snippets.expiresAt), gt(schema.snippets.expiresAt, new Date())),
      ),
    )
    .get();
}

snippetPublic.get("/s/:slug/og.png", async (c) => {
  const snip = liveSnippet(c.req.param("slug"));
  if (!snip) return c.notFound();
  const count =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.snippetFiles)
      .where(eq(schema.snippetFiles.snippetId, snip.id))
      .get()?.n ?? 0;
  const png = await renderSnippetCard(snip.title || "Untitled snippet", count);
  return c.body(png, 200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" });
});

snippetPublic.get("/s/:slug", async (c) => {
  const snip = liveSnippet(c.req.param("slug"));
  if (!snip) return c.notFound();
  const files = loadSnippetFiles(snip.id);
  track(c, "snippet", snip.id, "view");
  const viewsRow = db
    .select({ n: sql<number>`count(*)` })
    .from(schema.events)
    .where(and(eq(schema.events.kind, "snippet"), eq(schema.events.resourceId, snip.id)))
    .get();
  const renderedFiles = await renderSnippetFiles(
    files.map((f) => ({ filename: f.filename, language: f.language, content: f.content })),
  );
  return c.html(
    <SnippetView
      title={snip.title}
      description={snip.description}
      slug={snip.slug}
      views={viewsRow?.n ?? 0}
      authed={await isAuthed(c)}
      renderedFiles={renderedFiles}
    />,
  );
});

// ─── API (X-Share-Key) ──────────────────────────────────────────────────────
// Contract documented for agents in src/assets/llms/snippets.txt — keep the two in sync.

export const snippetApi = new Hono();

const apiFile = z.object({
  filename: z.string().trim().max(200).optional(),
  language: z.string().trim().max(40).nullable().optional(),
  content: z
    .string()
    .max(1_000_000)
    .refine((s) => s.trim().length > 0, "File content can't be empty"),
});
const apiFields = z.object({
  title: z.string().trim().max(200).nullable(),
  description: z.string().max(10_000).nullable(),
  slug: apiSlug,
  expiresAt: apiExpiresAt,
  files: z.array(apiFile).min(1, "A snippet needs at least one file").max(50),
});
const apiCreate = apiFields.partial({
  title: true,
  description: true,
  slug: true,
  expiresAt: true,
});
const apiPatch = apiFields.partial();

const cleanText = (s: string | null | undefined) => s?.trim() || null;
const toFiles = (files: z.output<typeof apiFile>[]): SnippetFileInput[] =>
  files.map((f, i) => ({
    filename: f.filename || `file-${i + 1}.txt`,
    language: cleanText(f.language),
    content: f.content,
  }));

function snippetJson(snip: Snippet) {
  return {
    id: snip.id,
    slug: snip.slug,
    title: snip.title,
    description: snip.description,
    expiresAt: snip.expiresAt?.toISOString() ?? null,
    expired: isExpired(snip.expiresAt),
    url: fullUrl("snippet", snip.slug),
    apiUrl: `${siteUrl}/api/snippets/${snip.slug}`,
    createdAt: snip.createdAt.toISOString(),
    files: loadSnippetFiles(snip.id).map((f) => ({
      filename: f.filename,
      language: f.language,
      content: f.content,
    })),
  };
}

const snippetBySlug = (slug: string) =>
  db.select().from(schema.snippets).where(eq(schema.snippets.slug, slug)).get();
const snippetById = (id: string) =>
  db.select().from(schema.snippets).where(eq(schema.snippets.id, id)).get();

snippetApi.get("/snippets", (c) => {
  const rows = db.select().from(schema.snippets).orderBy(desc(schema.snippets.createdAt)).all();
  return c.json(
    rows.map((s) => ({
      slug: s.slug,
      title: s.title,
      expiresAt: s.expiresAt?.toISOString() ?? null,
      expired: isExpired(s.expiresAt),
      url: fullUrl("snippet", s.slug),
      apiUrl: `${siteUrl}/api/snippets/${s.slug}`,
      createdAt: s.createdAt.toISOString(),
    })),
  );
});

snippetApi.post("/snippets", async (c) => {
  const body = await readJson(c, apiCreate);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  if (d.slug && snippetSlugTaken(d.slug)) {
    return c.json({ error: `Slug "${d.slug}" is already taken` }, 409);
  }
  const id = saveSnippet({
    slug: d.slug ?? freeSlug(snippetSlugTaken),
    title: cleanText(d.title),
    description: cleanText(d.description),
    expiresAt: d.expiresAt ? new Date(d.expiresAt) : null,
    files: toFiles(d.files),
  });
  const snip = snippetById(id);
  uploadTags(c, "snippets", id);
  return snip ? c.json(snippetJson(snip), 201) : c.json({ error: "Snippet vanished" }, 500);
});

snippetApi.get("/snippets/:slug", (c) => {
  const snip = snippetBySlug(c.req.param("slug"));
  return snip ? c.json(snippetJson(snip)) : c.json({ error: "Snippet not found" }, 404);
});

snippetApi.patch("/snippets/:slug", async (c) => {
  const snip = snippetBySlug(c.req.param("slug"));
  if (!snip) return c.json({ error: "Snippet not found" }, 404);
  const body = await readJson(c, apiPatch);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  const slug = d.slug ?? snip.slug;
  if (snippetSlugTaken(slug, snip.id)) {
    return c.json({ error: `Slug "${slug}" is already taken` }, 409);
  }
  saveSnippet(
    {
      slug,
      title: d.title === undefined ? snip.title : cleanText(d.title),
      description: d.description === undefined ? snip.description : cleanText(d.description),
      expiresAt:
        d.expiresAt === undefined ? snip.expiresAt : d.expiresAt ? new Date(d.expiresAt) : null,
      files: d.files
        ? toFiles(d.files)
        : loadSnippetFiles(snip.id).map(({ filename, language, content }) => ({
            filename,
            language,
            content,
          })),
    },
    snip.id,
  );
  const updated = snippetById(snip.id);
  return updated ? c.json(snippetJson(updated)) : c.json({ error: "Snippet vanished" }, 500);
});
