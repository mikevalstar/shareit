import { join } from "node:path";
import { putFile, r2, removeTree, storedFile, uploads } from "./storage";

export type Thumbnail = {
  revision: string;
  render: () => Promise<Buffer | null>;
};
type Kind = "file" | "inbox" | "album" | "snippet" | "poll" | "plan" | "site";

function digest(value: string) {
  return new Bun.CryptoHasher("sha256").update(value).digest("hex");
}

// Never put filenames, snippet text or user-supplied path components in the key.
function directory(kind: string, id: string) {
  return join(uploads, "thumbnails", digest(JSON.stringify([kind, id])));
}

export async function clearThumbnail(kind: Kind, id: string) {
  await removeTree(directory(kind, id)).catch(() =>
    console.warn("Could not remove thumbnail", kind, id),
  );
}

// Cache hits bypass both queues. Only one Chrome process and one media renderer
// run at a time, even during a cold dashboard load.
function queue() {
  let tail = Promise.resolve();
  return (task: () => Promise<string | null>) => {
    const next = tail.then(task);
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  };
}
const pages = queue();
const media = queue();
const pending = new Map<string, Promise<string | null>>();

export async function cachedThumbnail(
  kind: string,
  id: string,
  load: () => Promise<Thumbnail | null>,
) {
  const source = await load();
  if (!source) return null;
  const dir = directory(kind, id);
  const path = join(dir, digest("v1:" + source.revision) + ".webp");
  const active = pending.get(path);
  if (active) return active;
  const task = (async () => {
    if (await storedFile(path).exists()) return path;
    const schedule = kind === "plan" || kind === "site" ? pages : media;
    return schedule(async () => {
      // A publish, password change or deletion can race a queued screenshot.
      const current = async () => (await load())?.revision === source.revision;
      if (!(await current())) return null;
      const image = await source.render();
      if (!image || !(await current())) return null;
      // Keep one revision per item, including frequently changing poll tallies.
      await removeTree(dir);
      await putFile(path, image);
      if (!(await current())) {
        await removeTree(dir);
        return null;
      }
      return path;
    });
  })();
  pending.set(path, task);
  try {
    return await task;
  } finally {
    pending.delete(path);
  }
}

// Coalesce bursts of edits, votes and multi-photo uploads. A failed job or a
// process restart is harmless: the authenticated route fills missing objects.
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();
export function warmThumbnail(kind: Kind, id: string) {
  if (!r2) return;
  const key = kind + ":" + id;
  clearTimeout(scheduled.get(key));
  const timer = setTimeout(async () => {
    scheduled.delete(key);
    try {
      const { shareThumbnail } = await import("./share-thumbnail");
      await shareThumbnail(kind, id);
    } catch {
      console.warn("Could not prepare thumbnail", kind, id);
    }
  }, 500);
  timer.unref();
  scheduled.set(key, timer);
}
