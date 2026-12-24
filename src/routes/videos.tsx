import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { db, schema } from "@/db";
import { isExpired } from "@/lib/api-fields";
import { directDownload } from "@/lib/download";
import { storedFile } from "@/lib/storage";
import { track } from "@/lib/track";
import { videoTypes } from "@/lib/videos";
import { VideoPage } from "@/views/pages/video";

export const videoPublic = new Hono();

// Only serve the player assets, never arbitrary paths under node_modules.
for (const asset of ["alt/video.core.min.js", "video-js.min.css"]) {
  const file = Bun.file(new URL("../../node_modules/video.js/dist/" + asset, import.meta.url));
  videoPublic.get("/player/" + asset, () => new Response(file));
}

async function lookup(slug: string) {
  const row = await db.select().from(schema.files).where(eq(schema.files.slug, slug)).get();
  if (row && videoTypes.includes(row.mime) && !isExpired(row.expiresAt)) return row;
}

videoPublic.get("/v/:slug", async (c) => {
  const video = await lookup(c.req.param("slug"));
  if (!video) return c.notFound();
  c.header("Cache-Control", "private, no-store");
  return c.html(<VideoPage video={video} />);
});

// Count the first actual play per page, independent of preload and seeking.
videoPublic.post("/v/:slug/play", async (c) => {
  const video = await lookup(c.req.param("slug"));
  if (!video) return c.notFound();
  await track(c, "file", video.id, "play");
  return c.body(null, 204);
});

videoPublic.get("/v/:slug/media", async (c) => {
  const video = await lookup(c.req.param("slug"));
  if (!video) return c.notFound();
  const { storagePath, mime, size, expiresAt } = video;
  const redirect = directDownload(c.req.method, storagePath, expiresAt, mime);
  if (redirect) return redirect;
  const file = storedFile(storagePath);
  if (!(await file.exists())) return c.notFound();
  const headers = new Headers({
    "Content-Type": mime,
    "Content-Length": String(size),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  });
  const range = c.req.header("range");
  if (!range || c.req.method === "HEAD") return new Response(file.stream(), { headers });
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || !(match[1] || match[2]))
    return c.body(null, 416, { "Content-Range": `bytes */${size}` });
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(file.slice(start, end + 1).stream(), { status: 206, headers });
});
