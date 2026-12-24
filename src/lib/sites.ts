import { clearThumbnail, warmThumbnail } from "@/lib/thumbnail-cache";
import { diskFiles, putFile, r2, removeTree } from "@/lib/storage";
import { mkdir, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { BlobReader, type FileEntry, ZipReader } from "@zip.js/zip.js";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { newId } from "./ids";

export type Site = typeof schema.sites.$inferSelect;
export const siteDir = (id: string) => join(process.env.UPLOAD_DIR ?? "./uploads", "sites", id);
const MAX_EXPANDED = 500 * 1024 * 1024;

export class InvalidSite extends Error {}

export function validSitePath(path: string) {
  return (
    !/[\\:\p{Cc}]/u.test(path) &&
    path.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

async function extract(file: File, root: string) {
  const reader = new ZipReader(new BlobReader(file), {
    useWebWorkers: false,
    checkSignature: true,
  });
  try {
    const files: { entry: FileEntry; path: string }[] = [];
    let count = 0;
    let size = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      if (++count > 10000) throw new InvalidSite("ZIP exceeds 10,000 entries");
      const path = entry.filename.replace(/^(\.\/)+/, "").replace(/\/$/, "");
      if (!path && entry.directory && entry.filename === "./") continue;
      if (!validSitePath(path) || entry.symlink || entry.encrypted)
        throw new InvalidSite("Unsafe ZIP path, symbolic link or encrypted entry");
      if (entry.directory || path.split("/").some((p) => p.startsWith(".") || p === "__MACOSX"))
        continue;
      size += entry.uncompressedSize;
      if (size > MAX_EXPANDED) throw new InvalidSite("Site exceeds 500 MiB unpacked");
      files.push({ entry, path });
    }
    const prefix = files.some((f) => f.path === "index.html")
      ? ""
      : `${files[0]?.path.split("/")[0]}/`;
    if (
      !files.every((f) => f.path.startsWith(prefix)) ||
      !files.some((f) => f.path === `${prefix}index.html`)
    )
      throw new InvalidSite("Include index.html at the ZIP root or inside one enclosing folder");

    for (const { entry, path } of files) {
      const dest = join(root, path.slice(prefix.length));
      await mkdir(dirname(dest), { recursive: true });
      const handle = await open(dest, "wx");
      try {
        let written = 0;
        await entry.getData(
          new WritableStream<Uint8Array>({
            async write(chunk) {
              written += chunk.byteLength;
              if (written > entry.uncompressedSize) throw new InvalidSite("Invalid ZIP entry size");
              await handle.writeFile(chunk);
            },
          }),
        );
        if (written !== entry.uncompressedSize) throw new InvalidSite("Incomplete ZIP entry");
      } finally {
        await handle.close();
      }
    }
    return { size, fileCount: files.length };
  } catch (error) {
    if (error instanceof InvalidSite) throw error;
    if (
      error instanceof Error &&
      "code" in error &&
      ["EACCES", "ENOSPC", "EIO", "EROFS"].includes(String(error.code))
    )
      throw error;
    throw new InvalidSite("Invalid ZIP or conflicting file paths");
  } finally {
    await reader.close();
  }
}

type Build = Pick<Site, "filename" | "size" | "fileCount">;

async function publish(
  file: File,
  commit: (directory: string, build: Build) => Promise<Site | undefined>,
) {
  const directory = newId();
  const root = siteDir(directory);
  let saved: Site | undefined;
  try {
    const staging = r2 ? await mkdtemp(join(tmpdir(), "shareit-site-")) : root;
    let info;
    try {
      info = await extract(file, staging);
      if (r2)
        for await (const path of diskFiles(staging))
          await putFile(join(root, relative(staging, path)), Bun.file(path));
    } finally {
      if (r2) await rm(staging, { recursive: true, force: true });
    }
    const filename = file.name.split(/[/\\]/).pop()?.slice(0, 200) || "site.zip";
    saved = await commit(directory, { filename, ...info });
    if (saved) warmThumbnail("site", saved.id);
    return saved;
  } finally {
    if (!saved) await removeTree(root);
  }
}

export function deploySite(file: File, slug: string, expiresAt: Date | null) {
  return publish(file, async (id, build) => {
    if (expiresAt && expiresAt <= new Date())
      throw new InvalidSite("expiresAt must be in the future");
    return db
      .insert(schema.sites)
      .values({ id, slug, expiresAt, ...build })
      .onConflictDoNothing({ target: schema.sites.slug })
      .returning()
      .get();
  });
}

export async function republishSite(file: File, current: Site) {
  const { sites } = schema;
  // Switch directories in one SQL statement only if this revision is still live.
  const saved = await publish(
    file,
    async (deploymentId, build) =>
      await db
        .update(sites)
        .set({ deploymentId, ...build })
        .where(
          and(
            eq(sites.id, current.id),
            current.deploymentId
              ? eq(sites.deploymentId, current.deploymentId)
              : isNull(sites.deploymentId),
            or(isNull(sites.expiresAt), gt(sites.expiresAt, new Date())),
          ),
        )
        .returning()
        .get(),
  );
  if (saved) {
    const old = siteDir(current.deploymentId ?? current.id);
    await removeTree(old).catch((error) =>
      console.error("Could not remove previous deployment", old, error),
    );
  }
  return saved;
}

export async function removeSite(id: string) {
  // Stop serving first. Leave the expired row for a retry if disk cleanup fails.
  const row = await db
    .update(schema.sites)
    .set({ expiresAt: new Date() })
    .where(eq(schema.sites.id, id))
    .returning()
    .get();
  if (!row) return;
  await clearThumbnail("site", id);
  await removeTree(siteDir(row.deploymentId ?? id));
  await db.delete(schema.sites).where(eq(schema.sites.id, id)).run();
}

export async function cleanExpiredSites(now = new Date()) {
  const expired = await db
    .select({ id: schema.sites.id })
    .from(schema.sites)
    .where(lte(schema.sites.expiresAt, now))
    .all();
  for (const { id } of expired) {
    try {
      await removeSite(id);
    } catch (error) {
      console.error("Could not remove expired site", id, error);
    }
  }
}
