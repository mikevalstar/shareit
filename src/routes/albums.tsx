import { directDownload, disposition } from "@/lib/download";
import { storedBody, storedFile } from "@/lib/storage";
import { sharePage } from "@/lib/search";
import { uploadTags } from "@/lib/tags";
import { downloadZip } from "client-zip";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { isAuthed, requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newId, newSlug } from "@/lib/ids";
import { plainText, renderMarkdown } from "@/lib/markdown";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import {
  ALBUM_SLUG,
  type Album,
  addPhoto,
  albumBySlug,
  albumJson,
  albumSummaries,
  deleteAlbum,
  deletePhoto,
  liveAlbum,
  loadPhotos,
  type Photo,
  photoJson,
  photoPaths,
  photoUrls,
  setOrder,
  slugTaken,
  UnsupportedImage,
} from "@/lib/photos";
import { readJson } from "@/lib/read-json";
import { track } from "@/lib/track";
import {
  type AdminPhoto,
  AdminPhotoTile,
  AlbumForm,
  type AlbumFormValues,
  AlbumManage,
  type AlbumRow,
  Albums,
  AlbumView,
  PhotoView,
} from "@/views/pages";
import { formatTaken } from "@/views/pages/photo-view";

const isExpired = (a: Album, now = new Date()) => !!a.expiresAt && a.expiresAt <= now;

/* Upload failures are the uploader's fault (bad format) unless proven otherwise. */
type Ingested = { photo: Photo } | { error: string; status: 400 | 415 };

async function ingest(albumId: string, file: unknown): Promise<Ingested> {
  if (!(file instanceof File) || file.size === 0) return { error: "No file", status: 400 };
  try {
    return { photo: await addPhoto(albumId, file) };
  } catch (e) {
    if (e instanceof UnsupportedImage) return { error: e.message, status: 415 };
    throw e;
  }
}

// ─── Admin ──────────────────────────────────────────────────────────────────

export const albumsAdmin = new Hono();
albumsAdmin.use("*", requireAuth);

const albumFormSchema = z.object({
  title: z.string().trim().min(1, "A title is required").max(200),
  description: z.string().max(10_000).default(""),
  slug: z
    .string()
    .trim()
    .regex(ALBUM_SLUG, "Slug can only use letters, numbers, - and _")
    .or(z.literal(""))
    .default(""),
  expiresAt: z.iso.datetime().or(z.literal("")).default(""),
});

function parseAlbumForm(form: Record<string, string | File>) {
  const str = (k: string) => (typeof form[k] === "string" ? (form[k] as string) : "");
  const parsed = albumFormSchema.safeParse({
    title: str("title"),
    description: str("description"),
    slug: str("slug"),
    expiresAt: str("expiresAt"),
  });
  const values: AlbumFormValues = {
    title: str("title"),
    description: str("description"),
    slug: str("slug"),
    expiresAt: parsed.success && parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
  };
  if (!parsed.success) {
    return { values, error: parsed.error.issues[0]?.message ?? "Invalid input" } as const;
  }
  return { values, data: parsed.data } as const;
}

albumsAdmin.get("/albums", async (c) => {
  const pq = readPageQuery(c);
  const {
    total,
    rows: albums,
    error,
  } = await sharePage(pq, "albums", (ids) =>
    db.select().from(schema.albums).where(inArray(schema.albums.id, ids)).all(),
  );
  const now = new Date();
  const ids = albums.map((a) => a.id);
  const summaries = await albumSummaries(ids);
  const stats = await eventStatsForKind("album", ids, now);
  const rows: AlbumRow[] = albums.map((a) => {
    const s = summaries.get(a.id);
    return {
      id: a.id,
      slug: a.slug,
      title: a.title,
      photos: s?.count ?? 0,
      bytes: s?.bytes ?? 0,
      expiresAt: a.expiresAt,
      createdAt: a.createdAt,
      views: stats.get(a.id)?.views ?? 0,
      spark: stats.get(a.id)?.spark ?? [],
    };
  });

  const meta = buildPageMeta("/admin/albums", pq, total, error);
  return c.html(<Albums rows={rows} now={now} meta={meta} />);
});

albumsAdmin.get("/new/album", (c) =>
  c.html(<AlbumForm values={{ title: "", description: "", slug: "", expiresAt: null }} />),
);

albumsAdmin.post("/new/album", async (c) => {
  const form = parseAlbumForm(await c.req.parseBody());
  if (!form.data) return c.html(<AlbumForm values={form.values} error={form.error} />, 400);
  const slug = form.data.slug || newSlug();
  if (await slugTaken(slug)) {
    return c.html(<AlbumForm values={form.values} error={`/a/${slug} is already taken`} />, 400);
  }
  const id = newId();
  await db
    .insert(schema.albums)
    .values({
      id,
      slug,
      title: form.data.title,
      description: form.data.description.trim() || null,
      expiresAt: form.values.expiresAt,
    })
    .run();
  return c.redirect(`/admin/albums/${id}`);
});

const albumById = async (id: string) =>
  db.select().from(schema.albums).where(eq(schema.albums.id, id)).get();

/* Per-photo views and original downloads, for the manage grid. */
async function photoStats(photoIds: string[]) {
  const out = new Map<string, { views: number; downloads: number }>();
  if (photoIds.length === 0) return out;
  const rows = await db
    .select({
      id: schema.events.resourceId,
      action: schema.events.action,
      n: sql<number>`count(*)`,
    })
    .from(schema.events)
    .where(and(eq(schema.events.kind, "photo"), inArray(schema.events.resourceId, photoIds)))
    .groupBy(schema.events.resourceId, schema.events.action)
    .all();
  for (const r of rows) {
    const s = out.get(r.id) ?? { views: 0, downloads: 0 };
    if (r.action === "download") s.downloads += r.n;
    else s.views += r.n;
    out.set(r.id, s);
  }
  return out;
}

function adminPhoto(
  album: Album,
  p: Photo,
  stats?: { views: number; downloads: number },
): AdminPhoto {
  const urls = photoUrls(album.slug, p.id);
  return {
    id: p.id,
    filename: p.filename,
    thumb: urls.thumb,
    page: urls.page,
    taken: p.exif.taken ? formatTaken(p.exif.taken) : null,
    views: stats?.views ?? 0,
    downloads: stats?.downloads ?? 0,
  };
}

async function renderManage(
  c: Context,
  album: Album,
  extra: { values?: AlbumFormValues; error?: string; saved?: boolean } = {},
) {
  const photos = await loadPhotos(album.id);
  const stats = await photoStats(photos.map((p) => p.id));
  return c.html(
    <AlbumManage
      id={album.id}
      slug={album.slug}
      url={fullUrl("album", album.slug)}
      values={
        extra.values ?? {
          title: album.title,
          description: album.description ?? "",
          slug: album.slug,
          expiresAt: album.expiresAt,
        }
      }
      photos={photos.map((p) => adminPhoto(album, p, stats.get(p.id)))}
      totalBytes={photos.reduce((n, p) => n + p.size, 0)}
      manualOrder={photos.some((p) => p.position !== null)}
      expired={isExpired(album)}
      error={extra.error}
      saved={extra.saved}
    />,
    extra.error ? 400 : 200,
  );
}

albumsAdmin.get("/albums/:id", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.notFound();
  return renderManage(c, album, { saved: c.req.query("saved") === "1" });
});

albumsAdmin.post("/albums/:id", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.notFound();
  const form = parseAlbumForm(await c.req.parseBody());
  if (!form.data) return renderManage(c, album, { values: form.values, error: form.error });
  const slug = form.data.slug || album.slug;
  if (await slugTaken(slug, album.id)) {
    return renderManage(c, album, { values: form.values, error: `/a/${slug} is already taken` });
  }
  await db
    .update(schema.albums)
    .set({
      slug,
      title: form.data.title,
      description: form.data.description.trim() || null,
      expiresAt: form.values.expiresAt,
    })
    .where(eq(schema.albums.id, album.id))
    .run();
  return c.redirect(`/admin/albums/${album.id}?saved=1`);
});

albumsAdmin.post("/albums/:id/expire", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.notFound();
  await db
    .update(schema.albums)
    .set({ expiresAt: isExpired(album) ? null : new Date() })
    .where(eq(schema.albums.id, album.id))
    .run();
  return c.redirect("/admin/albums");
});

albumsAdmin.post("/albums/:id/delete", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.notFound();
  await deleteAlbum(album);
  return c.redirect("/admin/albums");
});

/* XHR target for the drop zone: responds with the rendered tile to slot into the grid. */
albumsAdmin.post("/albums/:id/photos", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.text("Album not found", 404);
  const result = await ingest(album.id, (await c.req.parseBody()).file);
  if ("error" in result) return c.text(result.error, result.status);
  const count = (
    await db
      .select({ n: sql<number>`count(*)` })
      .from(schema.photos)
      .where(eq(schema.photos.albumId, album.id))
      .get()
  )?.n;
  return c.html(
    <AdminPhotoTile
      albumId={album.id}
      photo={adminPhoto(album, result.photo)}
      position={count ?? 1}
    />,
    201,
  );
});

albumsAdmin.post("/albums/:id/photos/:photoId/delete", async (c) => {
  const id = c.req.param("id");
  const photo = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, c.req.param("photoId")), eq(schema.photos.albumId, id)))
    .get();
  if (!photo) return c.notFound();
  await deletePhoto(photo);
  return c.redirect(`/admin/albums/${id}`);
});

albumsAdmin.post("/albums/:id/order", async (c) => {
  const album = await albumById(c.req.param("id"));
  if (!album) return c.json({ error: "Album not found" }, 404);
  const body = z
    .object({ order: z.array(z.string()) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "order must be an array of photo ids" }, 400);
  const error = await setOrder(album.id, body.data.order);
  return error ? c.json({ error }, 400) : c.json({ ok: true });
});

albumsAdmin.post("/albums/:id/order/reset", async (c) => {
  const id = c.req.param("id");
  await setOrder(id, null);
  return c.redirect(`/admin/albums/${id}`);
});

// ─── Public ─────────────────────────────────────────────────────────────────

export const albumPublic = new Hono();

function photoCache(album: Album, visibility: "public" | "private") {
  const maxAge = visibility === "public" ? 604800 : 3600;
  if (!album.expiresAt) return `${visibility}, max-age=${maxAge}`;
  const remaining = Math.floor((album.expiresAt.getTime() - Date.now()) / 1000);
  if (remaining <= 0) return "private, no-store";
  return `${visibility}, max-age=${Math.min(maxAge, remaining)}, must-revalidate`;
}

function dateRange(photos: Photo[]) {
  const days = photos
    .map((p) => p.exif.taken?.slice(0, 10))
    .filter((d): d is string => !!d)
    .sort();
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
  if (first === last) return fmt(first, { dateStyle: "long" });
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${fmt(first, sameYear ? { month: "short", day: "numeric" } : { dateStyle: "medium" })} – ${fmt(last, { dateStyle: "medium" })}`;
}

albumPublic.get("/a/:slug", async (c) => {
  const album = await liveAlbum(c.req.param("slug"));
  if (!album) return c.notFound();
  const photos = await loadPhotos(album.id);
  await track(c, "album", album.id, "view");
  const authed = await isAuthed(c);
  const cover = photos[0];
  const range = dateRange(photos);
  return c.html(
    <AlbumView
      slug={album.slug}
      title={album.title}
      descriptionHtml={album.description ? renderMarkdown(album.description) : null}
      photos={photos.map((p) => ({
        id: p.id,
        width: p.width,
        height: p.height,
        ...photoUrls(album.slug, p.id),
      }))}
      totalBytes={photos.reduce((n, p) => n + p.size, 0)}
      dateRange={range}
      admin={authed ? { id: album.id } : null}
      og={{
        title: album.title,
        description:
          (album.description ? plainText(album.description) : null)?.slice(0, 300) ??
          `${photos.length} photo${photos.length === 1 ? "" : "s"}${range ? ` · ${range}` : ""}`,
        url: fullUrl("album", album.slug),
        ...(cover && {
          image: `${siteUrl}${photoUrls(album.slug, cover.id).display}`,
          imageSize: displaySize(cover),
        }),
        labels: [["Photos", String(photos.length)]],
      }}
    />,
  );
});

/* The display copy's pixel size, without opening the file. */
function displaySize(p: Photo): [number, number] {
  const scale = Math.min(1, 2560 / Math.max(p.width, p.height));
  return [Math.round(p.width * scale), Math.round(p.height * scale)];
}

/* Registered before /a/:slug/:photoId so "download.zip" isn't read as a photo id. */
albumPublic.get("/a/:slug/download.zip", async (c) => {
  const album = await liveAlbum(c.req.param("slug"));
  if (!album) return c.notFound();
  const photos = await loadPhotos(album.id);
  if (photos.length === 0) return c.notFound();
  await track(c, "album", album.id, "download-all");

  const seen = new Map<string, number>();
  function* entries() {
    for (const p of photos) {
      const n = seen.get(p.filename) ?? 0;
      seen.set(p.filename, n + 1);
      const dot = p.filename.lastIndexOf(".");
      const name =
        n === 0 ? p.filename : `${p.filename.slice(0, dot)}-${n + 1}${p.filename.slice(dot)}`;
      yield {
        name,
        lastModified: p.takenAt ?? p.createdAt,
        input: storedFile(photoPaths(p).original).stream(),
        size: p.size,
      };
    }
  }
  // Bun drops Content-Length on streamed bodies, so the browser shows no ETA for the zip.
  const zip = downloadZip(entries());
  zip.headers.set("Content-Disposition", `attachment; filename="${album.slug}.zip"`);
  zip.headers.set("Cache-Control", "private, no-store");
  return zip;
});

/* Thumbs and display copies stay visible to the signed-in owner even after expiry,
   so the manage page still renders. */
async function findPhoto(c: Context, opts: { ownerSeesExpired: boolean }) {
  const slug = c.req.param("slug") ?? "";
  const album =
    (await liveAlbum(slug)) ??
    (opts.ownerSeesExpired && (await isAuthed(c)) ? await albumBySlug(slug) : undefined);
  if (!album) return null;
  const photo = await db
    .select()
    .from(schema.photos)
    .where(
      and(eq(schema.photos.id, c.req.param("photoId") ?? ""), eq(schema.photos.albumId, album.id)),
    )
    .get();
  return photo ? { album, photo } : null;
}

albumPublic.get("/a/:slug/:photoId", async (c) => {
  const found = await findPhoto(c, { ownerSeesExpired: false });
  if (!found) return c.notFound();
  const { album, photo } = found;
  const photos = await loadPhotos(album.id);
  const index = photos.findIndex((p) => p.id === photo.id);
  const neighbour = (p: Photo | undefined) => {
    if (!p) return null;
    const urls = photoUrls(album.slug, p.id);
    return { page: urls.page, display: urls.display };
  };
  const urls = photoUrls(album.slug, photo.id);
  await track(c, "photo", photo.id, "view");
  return c.html(
    <PhotoView
      albumTitle={album.title}
      albumUrl={`/a/${album.slug}#p-${photo.id}`}
      index={index}
      count={photos.length}
      filename={photo.filename}
      width={photo.width}
      height={photo.height}
      size={photo.size}
      exif={photo.exif}
      display={urls.display}
      original={urls.original}
      prev={neighbour(photos[index - 1])}
      next={neighbour(photos[index + 1])}
      authed={await isAuthed(c)}
      og={{
        title: `${album.title} · ${index + 1} of ${photos.length}`,
        url: `${siteUrl}${urls.page}`,
        image: `${siteUrl}${urls.display}`,
        imageSize: displaySize(photo),
      }}
    />,
  );
});

albumPublic.get("/a/:slug/:photoId/thumb.webp", async (c) => {
  const found = await findPhoto(c, { ownerSeesExpired: true });
  if (!found) return c.notFound();
  const path = photoPaths(found.photo).thumb;
  return (
    directDownload(c.req.method, path, found.album.expiresAt, "image/webp") ??
    new Response(storedBody(path), {
      headers: { "Content-Type": "image/webp", "Cache-Control": photoCache(found.album, "public") },
    })
  );
});

albumPublic.get("/a/:slug/:photoId/display.jpg", async (c) => {
  const found = await findPhoto(c, { ownerSeesExpired: true });
  if (!found) return c.notFound();
  const path = photoPaths(found.photo).display;
  return (
    directDownload(c.req.method, path, found.album.expiresAt, "image/jpeg") ??
    new Response(storedBody(path), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": photoCache(found.album, "public") },
    })
  );
});

/* Not publicly cacheable on purpose: every original download should reach us to be counted. */
albumPublic.get("/a/:slug/:photoId/original", async (c) => {
  const found = await findPhoto(c, { ownerSeesExpired: false });
  if (!found) return c.notFound();
  const { photo } = found;
  await track(c, "photo", photo.id, "download");
  const path = photoPaths(photo).original;
  const attachment = disposition("attachment", photo.filename);
  return (
    directDownload(c.req.method, path, found.album.expiresAt, photo.mime, attachment) ??
    new Response(storedBody(path), {
      headers: {
        "Content-Type": photo.mime,
        "Content-Length": String(photo.size),
        "Content-Disposition": attachment,
        "Cache-Control": photoCache(found.album, "private"),
      },
    })
  );
});

// ─── API (X-Share-Key) ──────────────────────────────────────────────────────
// Contract documented for agents in src/assets/llms/albums.txt — keep the two in sync.

export const albumApi = new Hono();

const apiFields = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).nullable(),
  slug: z.string().regex(ALBUM_SLUG, "Slug can only use letters, numbers, - and _"),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
});
const apiCreate = apiFields.partial({ description: true, slug: true, expiresAt: true });
const apiPatch = apiFields.partial().extend({ order: z.array(z.string()).nullable().optional() });

const toDate = (iso: string | null | undefined) => (iso ? new Date(iso) : null);
const cleanDescription = (d: string | null | undefined) => d?.trim() || null;

albumApi.get("/albums", async (c) => {
  const albums = await db.select().from(schema.albums).orderBy(desc(schema.albums.createdAt)).all();
  const summaries = await albumSummaries(albums.map((a) => a.id));
  return c.json(
    albums.map((a) => ({
      slug: a.slug,
      title: a.title,
      photoCount: summaries.get(a.id)?.count ?? 0,
      url: fullUrl("album", a.slug),
      apiUrl: `${siteUrl}/api/albums/${a.slug}`,
      createdAt: a.createdAt.toISOString(),
    })),
  );
});

albumApi.post("/albums", async (c) => {
  const body = await readJson(c, apiCreate);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  const slug = d.slug ?? newSlug();
  if (await slugTaken(slug)) return c.json({ error: `Slug "${slug}" is already taken` }, 409);
  const album = await db
    .insert(schema.albums)
    .values({
      id: newId(),
      slug,
      title: d.title,
      description: cleanDescription(d.description),
      expiresAt: toDate(d.expiresAt),
    })
    .returning()
    .get();
  await uploadTags(c, "albums", album.id);
  return c.json(await albumJson(album), 201);
});

albumApi.get("/albums/:slug", async (c) => {
  const album = await albumBySlug(c.req.param("slug"));
  return album ? c.json(await albumJson(album)) : c.json({ error: "Album not found" }, 404);
});

albumApi.patch("/albums/:slug", async (c) => {
  const album = await albumBySlug(c.req.param("slug"));
  if (!album) return c.json({ error: "Album not found" }, 404);
  const body = await readJson(c, apiPatch);
  if ("error" in body) return c.json({ error: body.error }, 400);
  const d = body.data;
  const slug = d.slug ?? album.slug;
  if (await slugTaken(slug, album.id))
    return c.json({ error: `Slug "${slug}" is already taken` }, 409);
  if (d.order !== undefined) {
    const error = await setOrder(album.id, d.order);
    if (error) return c.json({ error }, 400);
  }
  const updated = await db
    .update(schema.albums)
    .set({
      slug,
      title: d.title ?? album.title,
      description:
        d.description === undefined ? album.description : cleanDescription(d.description),
      expiresAt: d.expiresAt === undefined ? album.expiresAt : toDate(d.expiresAt),
    })
    .where(eq(schema.albums.id, album.id))
    .returning()
    .get();
  return c.json(await albumJson(updated));
});

albumApi.post("/albums/:slug/photos", async (c) => {
  const album = await albumBySlug(c.req.param("slug"));
  if (!album) return c.json({ error: "Album not found" }, 404);
  const result = await ingest(album.id, (await c.req.parseBody()).file);
  if ("error" in result) return c.json({ error: result.error }, result.status);
  await uploadTags(c, "photos", result.photo.id);
  return c.json(photoJson(album, result.photo), 201);
});

albumApi.delete("/albums/:slug/photos/:photoId", async (c) => {
  const album = await albumBySlug(c.req.param("slug"));
  if (!album) return c.json({ error: "Album not found" }, 404);
  const photo = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, c.req.param("photoId")), eq(schema.photos.albumId, album.id)))
    .get();
  if (!photo) return c.json({ error: "Photo not found" }, 404);
  await deletePhoto(photo);
  return c.json({ deleted: true });
});
