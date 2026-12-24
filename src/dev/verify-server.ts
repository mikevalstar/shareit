import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { migrate } from "drizzle-orm/libsql/migrator";
import { join } from "node:path";
import { ticket } from "./preview";

assert(process.argv[2]);
process.chdir(process.argv[2]);
await writeFile(".git", "gitdir: dummy", { flag: "wx" });
const server = Bun.serve<unknown>({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => new Response(null, { status: 503 }),
});
const origin = server.url.origin;
process.env.PORT = String(server.port);
process.env.PUBLIC_URL = origin;
process.env.STORAGE_BACKEND = "disk";
delete process.env.TURSO_DB_URL;
delete process.env.TURSO_DB_TOKEN;
const { db } = await import("@/db");
await migrate(db, { migrationsFolder: join(import.meta.dir, "../../drizzle") });
const app = (await import("@/index")).default;
const dev = (await import("./server")).default;
const valid = ticket(process.env.WORKTREE_PASSWORD!, "/admin/albums");
const login = async (token: string, source = origin) =>
  fetch(origin + "/dev/login", {
    method: "POST",
    headers: { origin: source },
    body: new URLSearchParams({ ticket: token }),
    redirect: "manual",
  });
const page = async (headers = {}) => (await fetch(origin + "/login", { headers })).text();
const button = "Sign in to development environment";

try {
  // The normal entry point must never register these routes, even with a full dev environment.
  for (const entry of [app, dev]) {
    server.reload({ fetch: entry.fetch });
    if (entry === app || process.env.NODE_ENV === "production") {
      assert(!(await page()).includes(button));
      assert.equal((await fetch(origin + "/dev/preview")).status, 404);
      const result = await login(valid);
      assert.equal(result.status, 404);
      assert(!result.headers.has("set-cookie"));
    } else {
      assert((await page()).includes(button));
      assert(!(await page({ "x-forwarded-for": "192.0.2.1" })).includes(button));
      assert.equal((await login(valid, "https://example.org")).status, 404);
      assert.equal((await login("bad")).status, 403);
      const result = await login(valid);
      assert.equal(result.status, 303);
      assert.equal(result.headers.get("location"), "/admin/albums");
      assert(result.headers.get("set-cookie")?.includes("shareit_sid_"));
    }
  }
} finally {
  server.stop(true);
}
