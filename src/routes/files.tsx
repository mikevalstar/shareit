import { wakeVideos } from "@/lib/video-worker";
import {
  videoChunk,
  videoLimit,
  videoTypes,
  videoPath,
  uploadStatus,
  DiskFull,
  chunkSize,
  jobFor,
} from "@/lib/videos";
import { warmThumbnail } from "@/lib/thumbnail-cache";
import { directDownload, directFileDisposition, disposition } from "@/lib/download";
import { putFile, removeFile, storedFile, storedBody } from "@/lib/storage";
import { sharePage } from "@/lib/search";
import { uploadTags } from "@/lib/tags";

import { extname, join } from "node:path";
import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { apiExpiresAt, apiSlug, freeSlug, isExpired } from "@/lib/api-fields";
import { requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import {
  cancelDescription,
  canDescribe,
  descriptionStatus,
  enqueueDescription,
} from "@/lib/file-description";
import { newId, newSlug } from "@/lib/ids";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import { readJson } from "@/lib/read-json";
import { track } from "@/lib/track";
import { type FileRow, Files } from "@/views/pages";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
/* Behind Cloudflare Tunnel a request can't exceed 100 MB anyway. */
const MAX_BYTES = Number.parseInt(process.env.FILE_MAX_BYTES ?? "", 10) || 100 * 1024 * 1024;

type FileShare = typeof schema.files.$inferSelect;

async function fileSlugTaken(slug: string, exceptId?: string) {
  const row = await db
    .select({ id: schema.files.id })
    .from(schema.files)
    .where(eq(schema.files.slug, slug))
    .get();
  return !!row && row.id !== exceptId;
}

/* The client's name and type are untrusted: the name is only a download label (no path parts,
   no control characters), the disk path is ours, and a malformed type falls back to binary. */
function cleanFilename(name: string) {
  const base = name.split(/[/\\]/).pop() ?? "";
  return (
    base
      .replace(/\p{Cc}/gu, "")
      .trim()
      .slice(0, 200) || "file"
  );
}

async function storeFile(
  file: Blob,
  slug: string,
  expiresAt: Date | null,
  description: string | null,
  name: string,
): Promise<FileShare | undefined> {
  const id = newId();
  const filename = cleanFilename(name);
  const ext = extname(filename).toLowerCase();
  const storagePath = join(UPLOAD_DIR, `${id}${/^\.[a-z0-9]{1,16}$/.test(ext) ? ext : ""}`);
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream";
  let saved: FileShare | undefined;
  try {
    await putFile(storagePath, file);
    // Another request may have claimed this slug while the upload was being written.
    saved = await db
      .insert(schema.files)
      .values({ id, slug, filename, description, mime, size: file.size, storagePath, expiresAt })
      .onConflictDoNothing({ target: schema.files.slug })
      .returning()
      .get();
    if (saved) warmThumbnail("file", saved.id);
    if (saved && !saved.description && canDescribe(saved)) enqueueDescription(saved);
    return saved;
  } finally {
    if (!saved) await removeFile(storagePath);
  }
}

export const filesAdmin = new Hono();
filesAdmin.use("*", requireAuth);

const slugSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,40}$/)
  .optional()
  .or(z.literal(""));

filesAdmin.get("/:scope{files|videos}", async (c) => {
  const videos = c.req.param("scope") === "videos";
  const scope = videos ? "videos" : "files";
  const pq = readPageQuery(c);
  const {
    total,
    rows: all,
    error,
  } = await sharePage(pq, scope, (ids) =>
    db.select().from(schema.files).where(inArray(schema.files.id, ids)).all(),
  );
  const now = new Date();
  const ids = all.map((f) => f.id);
  const stats = await eventStatsForKind("file", ids, now);

  const jobs = new Map(
    videos && ids.length
      ? (await db.select().from(schema.videoJobs).where(inArray(schema.videoJobs.id, ids))).map(
          (job) => [job.id, job] as const,
        )
      : [],
  );
  const rows: FileRow[] = all.map((f) => {
    const eventStats = stats.get(f.id);
    return {
      job: jobs.get(f.id),
      id: f.id,
      slug: f.slug,
      filename: f.filename,
      description: f.description,
      descriptionStatus: canDescribe(f) ? descriptionStatus(f.id) : undefined,
      size: f.size,
      expiresAt: f.expiresAt,
      createdAt: f.createdAt,
      views: eventStats?.views ?? 0,
      spark: eventStats?.spark ?? [],
    };
  });

  const meta = buildPageMeta(c.req.path, pq, total, error);
  return c.html(
    <Files
      kind={videos ? "video" : "file"}
      rows={rows}
      suggestedSlug={newSlug()}
      now={now}
      meta={meta}
    />,
  );
});

filesAdmin.get("/videos/uploads/:token", async (c) => {
  c.header("Cache-Control", "no-store");
  const id = c.req.param("token");
  if (await jobFor(id)) return c.json({ complete: true });
  const status = await uploadStatus(id);
  return status ? c.json(status) : c.notFound();
});

filesAdmin.get("/videos/:id/status", async (c) => {
  c.header("Cache-Control", "no-store");
  const job = await jobFor(c.req.param("id"));
  return job ? c.json(job) : c.notFound();
});

filesAdmin.post("/videos/:id/retry", async (c) => {
  const jobs = schema.videoJobs;
  const job = await db
    .update(jobs)
    .set({ state: "queued", error: null, progress: 0, eta: null, updatedAt: new Date() })
    .where(and(eq(jobs.id, c.req.param("id")), eq(jobs.state, "failed")))
    .returning()
    .get();
  if (!job) return c.text("This job cannot be retried", 409);
  wakeVideos();
  return c.redirect("/admin/videos", 303);
});

filesAdmin.post("/videos", async (c) => {
  if (Number(c.req.header("content-length")) > chunkSize + 65536)
    return c.text("Chunk too large", 413);
  const form = await c.req.parseBody();
  const slug = slugSchema.safeParse(form.slug);
  const description = form.description ?? "";
  const file = form.file;
  if (
    !(file instanceof File) ||
    !slug.success ||
    typeof description !== "string" ||
    description.length > 500 ||
    typeof form.token !== "string"
  )
    return c.text("Invalid upload", 400);
  const total = Number(form.total);
  if (total > videoLimit) return c.text("Video too large", 413);
  if (!form.token && slug.data && (await fileSlugTaken(slug.data)))
    return c.text("Slug is already taken", 409);
  let destination = "";
  try {
    const chunk = await videoChunk(file, form.token, Number(form.offset), total, async (id) => {
      destination = slug.data || (await freeSlug(fileSlugTaken));
      const filename = cleanFilename(file.name).replace(/\.[^.]+$/, "") + ".mp4";
      try {
        await db.batch([
          db.insert(schema.files).values({
            id,
            slug: destination,
            filename,
            mime: "video/mp4",
            size: total,
            storagePath: videoPath(id, "pending"),
            description: description.trim() || null,
          }),
          db.insert(schema.videoJobs).values({ id }),
        ]);
      } catch (error) {
        if (await fileSlugTaken(destination)) return false;
        throw error;
      }
      return true;
    });
    if (!chunk) return c.text("Invalid video or chunk", 400);
    if (chunk.conflict) return c.text("Slug is already taken", 409);
    if (chunk.token) return c.json({ token: chunk.token });
    wakeVideos();
    return c.json({ url: fullUrl("video", destination) }, 201);
  } catch (error) {
    if (error instanceof DiskFull) return c.text(error.message, 507);
    throw error;
  }
});

filesAdmin.post("/files", async (c) => {
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || file.size === 0) return c.text("No file", 400);
  const slugInput = slugSchema.safeParse(form.slug);
  if (!slugInput.success) return c.text("Invalid slug", 400);
  if (slugInput.data && (await fileSlugTaken(slugInput.data)))
    return c.text("Slug is already taken", 409);
  const description = form.description ?? "";
  if (typeof description !== "string" || description.length > 500)
    return c.text("Invalid description", 400);
  const saved = await storeFile(
    file,
    slugInput.data || (await freeSlug(fileSlugTaken)),
    null,
    description.trim() || null,
    file.name,
  );
  if (!saved) return c.text("Slug is already taken", 409);
  return c.redirect(videoTypes.includes(saved.mime) ? "/admin/videos" : "/admin/files");
});

filesAdmin.get("/files/:id/description", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.files).where(eq(schema.files.id, id)).get();
  if (!row) return c.notFound();
  c.header("Cache-Control", "no-store");
  return c.json({ description: row.description, status: descriptionStatus(id) });
});

filesAdmin.post("/files/:id/describe", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.files).where(eq(schema.files.id, id)).get();
  if (!row || !canDescribe(row)) return c.notFound();
  enqueueDescription(row, true);
  return c.json({ status: "pending" }, 202);
});

filesAdmin.post("/:scope{files|videos}/:id/description", async (c) => {
  const id = c.req.param("id");
  const { description } = await c.req.parseBody();
  if (typeof description !== "string" || description.length > 500)
    return c.text("Invalid description", 400);
  const row = await db.select().from(schema.files).where(eq(schema.files.id, id)).get();
  if (!row) return c.notFound();
  cancelDescription(id);
  await db
    .update(schema.files)
    .set({ description: description.trim() || null })
    .where(eq(schema.files.id, id))
    .run();
  return c.redirect("/admin/" + c.req.param("scope"));
});

filesAdmin.post("/:scope{files|videos}/:id/expire", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.files).where(eq(schema.files.id, id)).get();
  if (!row) return c.notFound();
  await db
    .update(schema.files)
    .set({ expiresAt: isExpired(row.expiresAt) ? null : new Date() })
    .where(eq(schema.files.id, id))
    .run();
  return c.redirect("/admin/" + c.req.param("scope"));
});

export const filePublic = new Hono();

filePublic.get("/f/:slug", async (c) => {
  const slug = c.req.param("slug");
  const row = await db
    .select()
    .from(schema.files)
    .where(
      and(
        eq(schema.files.slug, slug),
        or(isNull(schema.files.expiresAt), gt(schema.files.expiresAt, new Date())),
      ),
    )
    .get();
  if (!row) return c.notFound();
  const f = storedFile(row.storagePath);
  if (!(await f.exists())) return c.notFound();
  await track(c, "file", row.id, "download");
  const mode = directFileDisposition(row.mime, row.size);
  if (mode) {
    const redirect = directDownload(
      c.req.method,
      row.storagePath,
      row.expiresAt,
      row.mime,
      disposition(mode, row.filename),
    );
    if (redirect) return redirect;
  }
  return new Response(storedBody(row.storagePath), {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(row.size),
      "Content-Disposition": disposition("inline", row.filename),
      // Uploads can be HTML or SVG; viewed inline they must not run script on this origin.
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// ─── API (X-Share-Key) ──────────────────────────────────────────────────────
// Contract documented for agents in src/assets/llms/files.txt — keep the two in sync.

export const fileApi = new Hono();

/* Multipart fields arrive as strings; an empty one means "not given". */
const apiUploadFields = z.object({
  slug: apiSlug.optional(),
  expiresAt: apiExpiresAt.optional(),
});
const apiPatch = z.object({
  slug: apiSlug.optional(),
  filename: z.string().trim().min(1).max(200).optional(),
  expiresAt: apiExpiresAt.optional(),
});

function fileJson(f: FileShare) {
  return {
    id: f.id,
    slug: f.slug,
    filename: f.filename,
    mime: f.mime,
    size: f.size,
    expiresAt: f.expiresAt?.toISOString() ?? null,
    expired: isExpired(f.expiresAt),
    url: fullUrl("file", f.slug),
    apiUrl: `${siteUrl}/api/files/${f.slug}`,
    createdAt: f.createdAt.toISOString(),
  };
}

const fileBySlug = async (slug: string) =>
  db.select().from(schema.files).where(eq(schema.files.slug, slug)).get();

fileApi.get("/files", async (c) => {
  const rows = await db.select().from(schema.files).orderBy(desc(schema.files.createdAt)).all();
  return c.json(rows.map(fileJson));
});

fileApi.post("/files", async (c) => {
  const tooLarge = { error: `File exceeds the ${MAX_BYTES} byte upload limit` };
  // Allow for multipart overhead on top of the file itself.
  const declared = Number.parseInt(c.req.header("content-length") ?? "0", 10);
  if (declared > MAX_BYTES + 64 * 1024) return c.json(tooLarge, 413);

  const form = await c.req.parseBody().catch(() => undefined);
  if (!form) return c.json({ error: "Body must be multipart/form-data" }, 400);
  const file = form.file;
  if (!(file instanceof File)) return c.json({ error: "file: a file part is required" }, 400);
  if (file.size === 0) return c.json({ error: "file: the file is empty" }, 400);
  if (file.size > MAX_BYTES) return c.json(tooLarge, 413);

  const field = (k: string) => (typeof form[k] === "string" && form[k] ? form[k] : undefined);
  const parsed = apiUploadFields.safeParse({ slug: field("slug"), expiresAt: field("expiresAt") });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return c.json({ error: `${issue?.path.join(".")}: ${issue?.message}` }, 400);
  }
  const { slug, expiresAt } = parsed.data;
  if (slug && (await fileSlugTaken(slug)))
    return c.json({ error: `Slug "${slug}" is already taken` }, 409);

  const row = await storeFile(
    file,
    slug ?? (await freeSlug(fileSlugTaken)),
    expiresAt ? new Date(expiresAt) : null,
    null,
    file.name,
  );
  if (!row) return c.json({ error: "Slug is already taken" }, 409);
  await uploadTags(c, "files", row.id);
  return c.json(fileJson(row), 201);
});

fileApi.get("/files/:slug", async (c) => {
  const row = await fileBySlug(c.req.param("slug"));
  return row ? c.json(fileJson(row)) : c.json({ error: "File not found" }, 404);
});

fileApi.patch("/files/:slug", async (c) => {
  const row = await fileBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "File not found" }, 404);
  const body = await readJson(c, apiPatch);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  const slug = d.slug ?? row.slug;
  if (await fileSlugTaken(slug, row.id))
    return c.json({ error: `Slug "${slug}" is already taken` }, 409);
  const updated = await db
    .update(schema.files)
    .set({
      slug,
      filename: d.filename === undefined ? row.filename : cleanFilename(d.filename),
      expiresAt:
        d.expiresAt === undefined ? row.expiresAt : d.expiresAt ? new Date(d.expiresAt) : null,
    })
    .where(eq(schema.files.id, row.id))
    .returning()
    .get();
  if (updated.filename !== row.filename) warmThumbnail("file", updated.id);
  return c.json(fileJson(updated));
});
