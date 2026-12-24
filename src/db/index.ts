import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { worktreeAccess } from "@/dev/preview";
import * as schema from "./schema";

const { TURSO_DB_URL: remoteUrl, TURSO_DB_TOKEN: authToken } = process.env;
const url = remoteUrl?.replace(/^turso:/, "https:");
if (!!url !== !!authToken) throw new Error("Set TURSO_DB_URL and TURSO_DB_TOKEN together");
export const isTurso = !!url;
if (url && !/^(libsql|https):\/\//.test(url)) throw new Error("Invalid Turso URL");
if (url && process.env.SHAREIT_WORKTREE === "1") {
  const preview = process.env.SHAREIT_TURSO_PREVIEW;
  if (
    preview !== "shareit-test" ||
    !/^https:\/\/shareit-test-[a-z0-9-]+\.[a-z0-9-]+\.turso\.io\/?$/.test(url) ||
    !worktreeAccess()
  ) {
    throw new Error("Remote worktree access is limited to an explicit shareit-test preview");
  }
}

const path = process.env.DB_PATH ?? "./data/shareit.db";
if (!url) mkdirSync(dirname(path), { recursive: true });
const client = createClient(
  url ? { url, authToken } : { url: pathToFileURL(path).href, timeout: 5000 },
);
if (!url) {
  await client.execute("PRAGMA journal_mode = WAL");
  await client.execute("PRAGMA foreign_keys = ON");
}
export const db = drizzle(client, { schema });
export { schema };
