import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import { extname, join } from "node:path";
import { and, eq, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { newId } from "./ids";

const formats = new Map([
  [".mp4", "video/mp4"],
  [".m4v", "video/mp4"],
  [".mov", "video/quicktime"],
  [".webm", "video/webm"],
]);
export const videoTypes = [...new Set(formats.values())];
export const videoAccept = [...formats.keys()].join(",");
export const videoLimit = 10 * 1024 ** 3;
export const chunkSize = 16 * 1024 ** 2;

async function videoType(file: File) {
  const type = formats.get(extname(file.name).toLowerCase());
  if (!type) return;
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (type === "video/webm")
    return header.length >= 4 && new DataView(header.buffer).getUint32(0) === 0x1a45dfa3
      ? type
      : undefined;
  if (header.length === 12 && String.fromCharCode(...header.slice(4, 8)) === "ftyp") return type;
}

export type VideoJob = typeof schema.videoJobs.$inferSelect;
export const stagingRoot = process.env.VIDEO_TEMP_DIR ?? "./data/video-tmp";
export const stagingDir = (id: string) => join(stagingRoot, "video-" + id);
export const videoPath = (id: string, name: string) =>
  join(process.env.UPLOAD_DIR ?? "./uploads", "videos", id, name);
export const jobFor = (id: string) =>
  db.select().from(schema.videoJobs).where(eq(schema.videoJobs.id, id)).get();
const week = 7 * 86400000;
const active = new Set<string>();
const validId = /^[A-Za-z0-9]{21}$/;
type Manifest = { name: string; total: number; offset: number; hashes: string[] };
export class DiskFull extends Error {}

export async function checkVideoSpace(bytes: number) {
  const disk = await statfs(stagingRoot);
  if (disk.bavail * disk.bsize < 20 * 1024 ** 3 + bytes)
    throw new DiskFull("Not enough free disk space. Keep 20 GB free.");
}

export async function uploadStatus(id: string): Promise<Manifest | undefined> {
  if (!validId.test(id)) return;
  const file = Bun.file(join(stagingDir(id), "upload.json"));
  if (await file.exists()) return file.json();
}

// The manifest is the commit point. After a crash a client can overwrite an
// unacknowledged tail, but never append past a missing or mismatched chunk.
export async function videoChunk(
  file: File,
  token: string,
  offset: number,
  total: number,
  finish: (id: string) => Promise<boolean>,
) {
  if (
    !Number.isSafeInteger(total) ||
    total > videoLimit ||
    total < 1 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= total ||
    file.size !== Math.min(chunkSize, total - offset) ||
    (token && !validId.test(token))
  )
    return;
  const id = token || newId();
  if (active.has(id)) return;
  active.add(id);
  const dir = stagingDir(id);
  try {
    let manifest: Manifest | undefined;
    if (!token) {
      if (offset || !(await videoType(file))) return;
      await mkdir(stagingRoot, { recursive: true, mode: 0o700 });
      await checkVideoSpace(total);
      await mkdir(dir, { mode: 0o700 });
      manifest = { name: file.name, total, offset: 0, hashes: [] };
    } else {
      if (offset + file.size === total && (await jobFor(id))) return;
      manifest = await uploadStatus(id);
      if (
        !manifest ||
        manifest.name !== file.name ||
        manifest.total !== total ||
        manifest.offset !== offset
      )
        return;
    }
    await checkVideoSpace(file.size);
    const data = new Uint8Array(await file.arrayBuffer());
    const handle = await open(join(dir, "source"), token ? "r+" : "wx", 0o600);
    try {
      if ((await handle.stat()).size < offset) return;
      await handle.truncate(offset);
      let written = 0;
      while (written < data.length) {
        const result = await handle.write(data, written, data.length - written, offset + written);
        if (!result.bytesWritten) throw Error("Incomplete write");
        written += result.bytesWritten;
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    manifest.offset += data.length;
    manifest.hashes.push(new Bun.CryptoHasher("sha256").update(data).digest("hex"));
    if (manifest.offset === total) {
      if (!(await finish(id))) return { conflict: true };
      await rm(join(dir, "upload.json"), { force: true });
      return { complete: true };
    }
    await Bun.write(join(dir, "next.json"), JSON.stringify(manifest));
    await rename(join(dir, "next.json"), join(dir, "upload.json"));
    return { token: id };
  } finally {
    active.delete(id);
  }
}

export async function cleanupVideos(now = Date.now()) {
  const cutoff = new Date(now - week);
  await mkdir(stagingRoot, { recursive: true, mode: 0o700 });
  for (const item of await readdir(stagingRoot, { withFileTypes: true })) {
    if (!item.name.startsWith("video-")) continue;
    const id = item.name.slice(6);
    if (!item.isDirectory() || !validId.test(id) || active.has(id)) continue;
    const dir = stagingDir(id);
    const info = await stat(dir).catch(() => null);
    if (!info || active.has(id)) continue;
    active.add(id);
    try {
      const job = await jobFor(id);
      if (job?.state !== "ready" && info.mtimeMs > cutoff.getTime()) continue;
      if (job?.state === "failed") {
        const changed = await db
          .update(schema.videoJobs)
          .set({
            state: "abandoned",
            error: "The original expired. Upload this video again.",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.videoJobs.id, id),
              eq(schema.videoJobs.state, "failed"),
              lt(schema.videoJobs.updatedAt, cutoff),
            ),
          )
          .returning()
          .get();
        if (!changed) continue;
      } else if (job && job.state !== "ready" && job.state !== "abandoned") continue;
      await rm(dir, { recursive: true, force: true });
    } finally {
      active.delete(id);
    }
  }
}
