import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { newId } from "./ids";

const formats = new Map([
  [".mp4", "video/mp4"],
  [".m4v", "video/mp4"],
  [".mov", "video/quicktime"],
  [".webm", "video/webm"],
]);
export const videoTypes = [...new Set(formats.values())];
export const videoAccept = [...formats.keys()].join(",");
export const videoLimit = 1024 ** 3;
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

// Keep each request below the tunnel limit. Only one request can own an upload
// at a time. Unfinished uploads expire after 15 minutes of inactivity.
type Upload = {
  dir: string;
  name: string;
  type: string;
  total: number;
  offset: number;
  timer?: Timer;
};
const pending = new Map<string, Upload>();

export async function videoChunk(file: File, token: string, offset: number, total: number) {
  if (
    !Number.isSafeInteger(total) ||
    total > videoLimit ||
    total < 1 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= total ||
    file.size !== Math.min(chunkSize, total - offset)
  )
    return;
  let upload = pending.get(token);
  if (!token && !offset) {
    const type = await videoType(file);
    if (!type) return;
    token = newId();
    upload = {
      dir: await mkdtemp(join(tmpdir(), "shareit-video-")),
      name: file.name,
      type,
      total,
      offset,
    };
  }
  if (!upload || upload.offset !== offset || upload.total !== total || upload.name !== file.name)
    return;
  pending.delete(token);
  clearTimeout(upload.timer);
  const { dir, name, type } = upload;
  const path = join(dir, "video");
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    await appendFile(path, new Uint8Array(await file.arrayBuffer()));
    upload.offset += file.size;
    if (upload.offset === total) return { blob: Bun.file(path, { type }), name, cleanup };
    upload.timer = setTimeout(() => {
      pending.delete(token);
      void cleanup().catch(() => console.error("Video upload cleanup failed"));
    }, 900000);
    upload.timer.unref();
    pending.set(token, upload);
    return { token };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
