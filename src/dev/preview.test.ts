import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { destination, ticket } from "./preview";

test("preview tickets are time-limited, local to one worktree and bound to an admin path", () => {
  const path = "/admin/albums?search=lake";
  const token = ticket("first", path);
  expect(destination("first", token)).toBe(path);
  expect(destination("second", token)).toBeNull();
  expect(destination("first", token + "x")).toBeNull();
  expect(destination("first", ticket("first", path, Date.now() - 900_001))).toBeNull();
  for (const invalid of [
    "//example.org",
    "/admin/../login",
    "/admin\\evil",
    "https://example.org",
  ]) {
    expect(() => ticket("first", invalid)).toThrow();
  }
});

for (const mode of ["development", "production"]) {
  test(`worktree login routes under NODE_ENV=${mode}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "shareit-preview-"));
    try {
      // Use a fresh module cache, isolated files and deliberately enabled worktree flags.
      const child = Bun.spawn([process.execPath, join(import.meta.dir, "verify-server.ts"), dir], {
        env: {
          ...process.env,
          NODE_ENV: mode,
          SHAREIT_WORKTREE: "1",
          WORKTREE_PASSWORD: crypto.randomUUID(),
          DB_PATH: "./data/worktree.db",
          UPLOAD_DIR: "./uploads",
          INBOX_DIR: "./uploads/inbox",
          AUTO_TAGS: "off",
        },
        stderr: "inherit",
      });
      expect(await child.exited).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
