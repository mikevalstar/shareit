import { lstat, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";

export const uploads = resolve(process.env.UPLOAD_DIR ?? "./uploads");
export const inbox = resolve(process.env.INBOX_DIR ?? join(uploads, "inbox"));

function connect() {
  const {
    STORAGE_BACKEND,
    R2_BUCKET: bucket,
    R2_ENDPOINT: endpoint,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!STORAGE_BACKEND || STORAGE_BACKEND === "disk") return;
  if (STORAGE_BACKEND !== "r2" || !bucket || !endpoint || !accessKeyId || !secretAccessKey)
    throw Error("Check STORAGE_BACKEND and R2 credentials");
  if (
    process.env.NODE_ENV === "test" ||
    (process.env.SHAREIT_WORKTREE === "1" && bucket !== "shareit-test")
  )
    throw Error("Refusing remote storage outside the test bucket in a worktree or during tests");
  if (inbox === uploads || uploads.startsWith(inbox + sep))
    throw Error("Inbox cannot contain the upload directory");
  return new Bun.S3Client({ bucket, endpoint, accessKeyId, secretAccessKey, region: "auto" });
}
export const r2 = connect();

// Database paths stay unchanged. Inbox may be nested under uploads or separate.
export function objectKey(path: string) {
  const absolute = resolve(path);
  for (const [root, prefix] of [
    [inbox, "inbox"],
    [uploads, "uploads"],
  ] as const) {
    if (absolute === root) break;
    if (absolute.startsWith(root + sep))
      return prefix + "/" + relative(root, absolute).split(sep).join("/");
  }
  throw Error("Storage path outside configured roots");
}

export function storedFile(path: string) {
  return r2 ? r2.file(objectKey(path)) : Bun.file(path);
}
export function storedBody(path: string) {
  return r2 ? r2.file(objectKey(path)).stream() : Bun.file(path);
}
export async function putFile(path: string, data: Blob | Uint8Array | ArrayBuffer | string) {
  if (r2) await r2.write(objectKey(path), data);
  else await Bun.write(path, data);
}
export async function removeFile(path: string) {
  if (r2) await r2.delete(objectKey(path));
  else await rm(path, { force: true });
}
export async function removeTree(path: string) {
  if (!r2) return rm(path, { recursive: true, force: true });
  const prefix = objectKey(path) + "/";
  for (;;) {
    const { contents } = await r2.list({ prefix, maxKeys: 50 });
    if (!contents?.length) return;
    await Promise.all(contents.map(({ key }) => r2.delete(key)));
  }
}
export async function siteEntry(path: string) {
  if (!r2) {
    const info = await stat(path).catch(() => null);
    return info?.isDirectory() ? "directory" : info?.isFile() ? "file" : null;
  }
  const key = objectKey(path);
  if (await r2.file(key).exists()) return "file";
  return (await r2.list({ prefix: key + "/", maxKeys: 1 })).contents?.length ? "directory" : null;
}
export async function localCopy<T>(path: string, read: (path: string) => Promise<T>) {
  if (!r2) return read(path);
  const dir = await mkdtemp(join(tmpdir(), "shareit-"));
  try {
    const file = join(dir, "input");
    await Bun.write(file, new Response(storedFile(path).stream()));
    return await read(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function* diskFiles(root: string): AsyncGenerator<string> {
  if (!(await lstat(root)).isDirectory()) throw Error("Expected a directory: " + root);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) yield* diskFiles(path);
    else if (entry.isFile()) yield path;
    else throw Error("Unexpected storage entry: " + path);
  }
}
