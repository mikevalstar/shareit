import { clearThumbnail, warmThumbnail } from "@/lib/thumbnail-cache";
import { putFile, removeTree } from "@/lib/storage";

import { extname, join } from "node:path";
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import exifr from "exifr";
import sharp, { type Metadata } from "sharp";
import { db, schema } from "@/db";
import type { PhotoExif } from "@/db/schema";
import { siteUrl } from "./config";
import { newId } from "./ids";

export type Album = typeof schema.albums.$inferSelect;
export type Photo = typeof schema.photos.$inferSelect;

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";

export const ALBUM_SLUG = /^[a-zA-Z0-9_-]{1,40}$/;

/* Long edge of the viewing copy: sharp on a retina laptop, ~0.5–2 MB as JPEG. */
const DISPLAY_EDGE = 2560;
/* Thumbs are bounded by height (the grid's row height, doubled for retina). */
const THUMB_BOX = { width: 1200, height: 600 };

/* What sharp can decode that's worth sharing. RAW never gets here — sharp doesn't read it. */
const FORMATS: Record<string, { ext: string; mime: string }> = {
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  webp: { ext: "webp", mime: "image/webp" },
  tiff: { ext: "tif", mime: "image/tiff" },
};
/* HEIF covers both AVIF (decodable) and phone HEIC (HEVC; prebuilt sharp can't decode it). */
const formatOf = (m: Metadata) =>
  m.format === "heif"
    ? m.compression === "av1"
      ? { ext: "avif", mime: "image/avif" }
      : { ext: "heic", mime: "image/heic" }
    : m.format
      ? FORMATS[m.format]
      : undefined;

export class UnsupportedImage extends Error {}

// ─── Storage ────────────────────────────────────────────────────────────────

const albumDir = (albumId: string) => join(UPLOAD_DIR, "albums", albumId);

export function photoPaths(p: Pick<Photo, "id" | "albumId" | "ext">) {
  const dir = join(albumDir(p.albumId), p.id);
  return {
    dir,
    original: join(dir, `original.${p.ext}`),
    display: join(dir, "display.jpg"),
    thumb: join(dir, "thumb.webp"),
  };
}

export function photoUrls(slug: string, photoId: string) {
  const page = `/a/${slug}/${photoId}`;
  return {
    page,
    original: `${page}/original`,
    display: `${page}/display.jpg`,
    thumb: `${page}/thumb.webp`,
  };
}

// ─── Ingest ─────────────────────────────────────────────────────────────────

/* Decodes once, writes the two derived sizes, then keeps the original byte-for-byte.
   Anything sharp can't read (RAW, HEVC-HEIC, junk) throws UnsupportedImage. */
export async function addPhoto(
  albumId: string,
  file: File,
  connection: Pick<typeof db, "insert"> = db,
): Promise<Photo> {
  const buf = Buffer.from(await file.arrayBuffer());
  const meta = await sharp(buf)
    .metadata()
    .catch(() => null);
  const format = meta ? formatOf(meta) : undefined;
  if (!meta || !format) throw new UnsupportedImage("Not a JPEG, PNG, WebP, AVIF or TIFF image");

  const id = newId();
  const nameExt = extname(file.name).slice(1).toLowerCase();
  const ext = /^[a-z0-9]{1,5}$/.test(nameExt) ? nameExt : format.ext;
  const paths = photoPaths({ id, albumId, ext });

  const img = sharp(buf, { failOn: "error" }).rotate();
  const [display, thumb] = await Promise.all([
    img
      .clone()
      .resize({
        width: DISPLAY_EDGE,
        height: DISPLAY_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 85, progressive: true })
      .toBuffer(),
    img
      .clone()
      .resize({ ...THUMB_BOX, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer(),
  ]).catch(() => {
    throw new UnsupportedImage("Couldn't decode that image");
  });

  const { exif, takenAt } = await readExif(buf);
  const size = meta.autoOrient ?? { width: meta.width ?? 0, height: meta.height ?? 0 };
  try {
    // Finish all uploads before cleanup so a late write cannot recreate a deleted photo.
    const writes = await Promise.allSettled([
      putFile(paths.display, display),
      putFile(paths.thumb, thumb),
      putFile(paths.original, buf),
    ]);
    const failed = writes.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    const photo = await connection
      .insert(schema.photos)
      .values({
        id,
        albumId,
        filename: file.name || `photo.${ext}`,
        ext,
        mime: format.mime,
        size: buf.length,
        width: size.width,
        height: size.height,
        takenAt,
        exif,
      })
      .returning()
      .get();
    warmThumbnail("album", albumId);
    return photo;
  } catch (error) {
    await removeTree(paths.dir);
    throw error;
  }
}

type RawExif = Record<string, unknown>;

const str = (raw: RawExif, k: string) => {
  const v = raw[k];
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\0/g, "").trim();
  return s || undefined;
};
const num = (raw: RawExif, k: string) => {
  const v = raw[k];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};

async function readExif(buf: Buffer): Promise<{ exif: PhotoExif; takenAt: Date | null }> {
  // reviveValues: false keeps dates as the camera's strings instead of server-local Dates.
  const raw: RawExif | undefined = await exifr
    .parse(buf, { tiff: true, exif: true, gps: true, reviveValues: false, translateValues: false })
    .catch(() => undefined);
  if (!raw) return { exif: {}, takenAt: null };

  const stamp = str(raw, "DateTimeOriginal") ?? str(raw, "CreateDate");
  const m = stamp?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  const taken = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : undefined;
  const offset = str(raw, "OffsetTimeOriginal") ?? str(raw, "OffsetTime");
  // Without an offset the camera's wall clock is treated as UTC — only used for sorting.
  const when = taken
    ? new Date(`${taken}${offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : "Z"}`)
    : null;

  const lat = num(raw, "latitude");
  const lon = num(raw, "longitude");
  const alt = num(raw, "GPSAltitude");
  const exif: PhotoExif = {
    make: str(raw, "Make"),
    model: str(raw, "Model"),
    lens: str(raw, "LensModel"),
    focalLength: num(raw, "FocalLength"),
    focalLength35: num(raw, "FocalLengthIn35mmFormat"),
    fNumber: num(raw, "FNumber"),
    exposureTime: num(raw, "ExposureTime"),
    iso: num(raw, "ISO"),
    exposureBias: num(raw, "ExposureCompensation"),
    taken,
    offset,
    gps:
      lat !== undefined && lon !== undefined && (lat !== 0 || lon !== 0)
        ? { lat, lon, ...(alt !== undefined && { alt }) }
        : undefined,
  };
  return {
    exif: JSON.parse(JSON.stringify(exif)) as PhotoExif, // drop undefined keys
    takenAt: when && !Number.isNaN(when.getTime()) ? when : null,
  };
}

// ─── Reads ──────────────────────────────────────────────────────────────────

const notExpired = (now: Date) =>
  or(isNull(schema.albums.expiresAt), gt(schema.albums.expiresAt, now));

export const albumBySlug = (slug: string) =>
  db.select().from(schema.albums).where(eq(schema.albums.slug, slug)).get();

/* Public lookups: an expired album is simply not there. */
export const liveAlbum = (slug: string) =>
  db
    .select()
    .from(schema.albums)
    .where(and(eq(schema.albums.slug, slug), notExpired(new Date())))
    .get();

export async function slugTaken(slug: string, exceptId?: string) {
  const row = await albumBySlug(slug);
  return !!row && row.id !== exceptId;
}

/* Manual positions first, then capture time, then filename for photos with no EXIF date. */
export function loadPhotos(albumId: string, limit = -1) {
  const p = schema.photos;
  return db
    .select()
    .from(p)
    .where(eq(p.albumId, albumId))
    .orderBy(
      sql`${p.position} is null`,
      asc(p.position),
      sql`${p.takenAt} is null`,
      asc(p.takenAt),
      asc(p.filename),
    )
    .limit(limit)
    .all();
}

/* Count and bytes for each album in a list. */
export async function albumSummaries(albumIds: string[]) {
  const out = new Map<string, { count: number; bytes: number }>();
  if (albumIds.length === 0) return out;
  const p = schema.photos;
  const totals = await db
    .select({ albumId: p.albumId, n: sql<number>`count(*)`, bytes: sql<number>`sum(${p.size})` })
    .from(p)
    .where(inArray(p.albumId, albumIds))
    .groupBy(p.albumId)
    .all();
  for (const id of albumIds) out.set(id, { count: 0, bytes: 0 });
  for (const t of totals) {
    out.set(t.albumId, {
      count: t.n,
      bytes: t.bytes,
    });
  }
  return out;
}

// ─── Writes ─────────────────────────────────────────────────────────────────

/* ids must be exactly the album's photos; null goes back to capture order. */
export async function setOrder(albumId: string, ids: string[] | null): Promise<string | null> {
  if (ids === null) {
    await db
      .update(schema.photos)
      .set({ position: null })
      .where(eq(schema.photos.albumId, albumId))
      .run();
    warmThumbnail("album", albumId);
    return null;
  }
  const current = new Set((await loadPhotos(albumId)).map((p) => p.id));
  if (
    ids.length !== current.size ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => current.has(id))
  ) {
    return "order must list every photo in the album exactly once";
  }
  await db.transaction(async (tx) => {
    for (const [position, id] of ids.entries()) {
      await tx.update(schema.photos).set({ position }).where(eq(schema.photos.id, id)).run();
    }
  });
  warmThumbnail("album", albumId);
  return null;
}

export async function deletePhoto(photo: Photo) {
  await db.delete(schema.photos).where(eq(schema.photos.id, photo.id)).run();
  await removeTree(photoPaths(photo).dir);
  if ((await loadPhotos(photo.albumId, 1)).length) warmThumbnail("album", photo.albumId);
  else await clearThumbnail("album", photo.albumId);
}

export async function deleteAlbum(album: Album) {
  await db.delete(schema.albums).where(eq(schema.albums.id, album.id)).run(); // photos cascade
  await removeTree(albumDir(album.id));
  await clearThumbnail("album", album.id);
}

// ─── API shape ──────────────────────────────────────────────────────────────

export async function albumJson(album: Album) {
  const photos = await loadPhotos(album.id);
  const base = `${siteUrl}/a/${album.slug}`;
  return {
    id: album.id,
    slug: album.slug,
    title: album.title,
    description: album.description,
    expiresAt: album.expiresAt?.toISOString() ?? null,
    manualOrder: photos.some((p) => p.position !== null),
    url: base,
    apiUrl: `${siteUrl}/api/albums/${album.slug}`,
    uploadUrl: `${siteUrl}/api/albums/${album.slug}/photos`,
    createdAt: album.createdAt.toISOString(),
    photos: photos.map((p) => photoJson(album, p)),
  };
}

export function photoJson(album: Album, p: Photo) {
  const urls = photoUrls(album.slug, p.id);
  return {
    id: p.id,
    filename: p.filename,
    width: p.width,
    height: p.height,
    size: p.size,
    takenAt: p.takenAt?.toISOString() ?? null,
    url: `${siteUrl}${urls.page}`,
    originalUrl: `${siteUrl}${urls.original}`,
  };
}
