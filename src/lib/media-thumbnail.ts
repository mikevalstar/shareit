import { storedFile } from "@/lib/storage";
import sharp from "sharp";
import { fileThumbnail } from "./file-thumbnail";
import { loadPhotos, photoPaths } from "./photos";
import { textThumbnail } from "./text-thumbnail";

async function albumThumbnail(id: string) {
  const photos = await loadPhotos(id, 3);
  if (!photos.length) return null;
  // A collage only depends on the ordered first three immutable photo thumbnails.
  const paths = photos.map((photo) => photoPaths(photo).thumb);
  return {
    revision: JSON.stringify(paths),
    render: () => renderAlbum(paths),
  };
}

async function renderAlbum(paths: string[]) {
  const split = paths.length === 3 ? 244 : 190;
  const panels = await Promise.all(
    paths.map(async (path, index) => {
      const left = index === 0 ? 0 : split + 4;
      const top = index === 2 ? 110 : 0;
      const width = paths.length === 1 ? 384 : left ? 384 - left : split;
      const height = left && paths.length === 3 ? 106 : 216;
      const input = await sharp(Buffer.from(await storedFile(path).arrayBuffer()))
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

export async function mediaThumbnail(kind: string, id: string) {
  switch (kind) {
    case "inbox":
    case "file":
      return fileThumbnail(kind, id);
    case "album":
      return albumThumbnail(id);
    case "snippet":
    case "poll":
      return textThumbnail(kind, id);
    default:
      return null;
  }
}
