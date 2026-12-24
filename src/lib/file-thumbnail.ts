import { videoPath } from "./videos";
import { storedFile, localCopy } from "@/lib/storage";
import { execFile } from "node:child_process";
import { extname, resolve } from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { formatSize } from "./format";

const width = 384;
const height = 216;
const run = promisify(execFile);

// Select raster decoders by signature. Never render uploaded SVGs as markup.
export function isRaster(header: Buffer) {
  const hex = header.toString("hex");
  return (
    /^(ffd8ff|89504e470d0a1a0a|474946383[79]61|49492a00|4d4d002a)/.test(hex) ||
    (hex.startsWith("52494646") && hex.slice(16, 24) === "57454250") ||
    /^66747970(61766966|61766973|68656963|6d696631)/.test(hex.slice(8))
  );
}

async function firstPage(path: string) {
  const poppler = Bun.which("pdftoppm");
  const limit = Bun.which("prlimit");
  if (!poppler || !limit) return null;
  const { stdout } = await run(
    limit,
    [
      "--as=536870912",
      "--cpu=3",
      "--",
      poppler,
      "-singlefile",
      "-f",
      "1",
      "-l",
      "1",
      "-scale-to",
      "768",
      "-png",
      resolve(path),
    ],
    { encoding: "buffer", timeout: 4000, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024 },
  );
  return sharp(stdout).resize(width, height, { position: "top" }).webp().toBuffer();
}

function fileLabel(filename: string) {
  const ext = extname(filename).slice(1).toUpperCase();
  return /^[A-Z0-9]{1,8}$/.test(ext) ? ext : "FILE";
}

function fileCard(label: string, size: number) {
  const accent = /^(PDF|PPTX?|ODP)$/.test(label)
    ? "#be4159"
    : /^(ZIP|TAR|GZ|RAR|7Z)$/.test(label)
      ? "#a35616"
      : /^(CSV|XLSX?|ODS)$/.test(label)
        ? "#127266"
        : "#3052af";
  // The two text values are restricted to ASCII letters, numbers and punctuation.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216">
    <rect width="384" height="216" fill="#fff"/>
    <g fill="${accent}">
      <rect width="384" height="216" opacity=".1"/>
      <circle cx="365" cy="-12" r="110" opacity=".06"/>
      <circle cx="30" cy="240" r="108" opacity=".06"/>
      <path d="M42 48h61l32 32v96H42z" opacity=".17"/>
      <path d="M38 42h61l32 32v96H38z" fill="white"/>
      <path d="M99 42v32h32z" opacity=".3"/>
      <path d="M57 96h55M57 115h55M57 134h33" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>
      <text x="161" y="109" font-family="sans-serif" font-weight="bold" font-size="${Math.min(50, Math.floor(235 / label.length))}">${label}</text>
      <text x="163" y="147" font-family="sans-serif" font-size="26" fill="#344462">${formatSize(size)}</text>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).webp().toBuffer();
}

export async function fileThumbnail(kind: "file" | "inbox", id: string) {
  const table = kind === "file" ? schema.files : schema.inbox;
  const row = await db
    .select({ filename: table.filename, storagePath: table.storagePath, size: table.size })
    .from(table)
    .where(eq(table.id, id))
    .get();
  if (!row) return null;

  // Uploads are immutable. Renaming only changes the fallback card if its label changes.
  const { storagePath: path, size } = row;
  if (kind === "file" && path === videoPath(id, "pending")) return null;
  if (kind === "file" && path === videoPath(id, "video.mp4")) {
    const poster = videoPath(id, "poster.jpg");
    return {
      revision: poster,
      render: async () =>
        sharp(Buffer.from(await storedFile(poster).arrayBuffer()))
          .resize(width, height, { fit: "contain" })
          .webp()
          .toBuffer(),
    };
  }
  const label = fileLabel(row.filename);
  return {
    revision: JSON.stringify([path, size, label]),
    render: () => renderFile(path, label, size),
  };
}

async function renderFile(path: string, label: string, size: number) {
  if (size <= 32 * 1024 * 1024) {
    // Let transient object read failures propagate rather than persisting a fallback.
    const file = storedFile(path);
    const header = Buffer.from(await file.slice(0, 16).arrayBuffer());
    if (isRaster(header)) {
      const bytes = Buffer.from(await file.arrayBuffer());
      try {
        return await sharp(bytes, {
          limitInputPixels: 48_000_000,
        })
          .rotate()
          .resize(width, height, { position: sharp.strategy.attention })
          .timeout({ seconds: 4 })
          .webp()
          .toBuffer();
      } catch {
        // Corrupt or unusually expensive images still get a type card.
      }
    } else if (header.toString("latin1").startsWith("%PDF-")) {
      const page = await localCopy(path, (input) => firstPage(input).catch(() => null));
      if (page) return page;
    }
  }
  return fileCard(label, size);
}
