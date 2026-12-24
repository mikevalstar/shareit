import { storedFile } from "@/lib/storage";
import sharp from "sharp";
import { fileThumbnail } from "./file-thumbnail";
import { htmlThumbnail } from "./html-thumbnail";
import { loadPhotos, photoPaths } from "./photos";
import { textThumbnail } from "./text-thumbnail";

async function albumThumbnail(id: string) {
  const photos = await loadPhotos(id, 3);
  if (!photos.length) return null;
  const split = photos.length === 3 ? 244 : 190;
  const panels = await Promise.all(
    photos.map(async (photo, index) => {
      const left = index === 0 ? 0 : split + 4;
      const top = index === 2 ? 110 : 0;
      const width = photos.length === 1 ? 384 : left ? 384 - left : split;
      const height = left && photos.length === 3 ? 106 : 216;
      const input = await sharp(
        Buffer.from(await storedFile(photoPaths(photo).thumb).arrayBuffer()),
      )
        .resize(width, height)
        .png()
        .toBuffer();
      return { left, top, input };
    }),
  );
  return sharp({ create: { width: 384, height: 216, channels: 3, background: "#fff" } })
    .composite(panels)
    .webp({ quality: 84 })
    .toBuffer();
}

// Keep Chrome launches serial and separate from the cheaper previews.
function queue() {
  let tail = Promise.resolve();
  return (task: () => Promise<Buffer | null>, signal: AbortSignal) => {
    const next = tail.then(() => (signal.aborted ? null : task()));
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  };
}
const pages = queue();
const media = queue();

export function shareThumbnail(kind: string, id: string, signal: AbortSignal) {
  switch (kind) {
    case "site":
    case "plan":
      return pages(() => htmlThumbnail(kind, id), signal);
    case "inbox":
    case "file":
      return media(() => fileThumbnail(kind, id), signal);
    case "album":
      return media(() => albumThumbnail(id), signal);
    case "snippet":
    case "poll":
      return media(() => textThumbnail(kind, id), signal);
    default:
      return null;
  }
}
