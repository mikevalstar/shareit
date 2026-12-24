import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("R2 migration maps upload and inbox paths, verifies retries and refuses conflicts", async () => {
  const root = await mkdtemp(join(tmpdir(), "shareit-storage-"));
  const objects = new Map<string, Uint8Array>();
  let writes = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (req.method === "PUT") {
        writes++;
        objects.set(path, await req.bytes());
        return new Response(null, { headers: { ETag: '"test"' } });
      }
      const bytes = objects.get(path);
      return bytes ? new Response(bytes) : new Response(null, { status: 404 });
    },
  });
  const uploads = join(root, "uploads");
  const inbox = join(uploads, "inbox");
  async function copy(bucket = "shareit-test", source = inbox) {
    const proc = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(import.meta.dir, "scripts/migrate-storage.ts"),
        bucket,
      ],
      {
        cwd: root,
        env: {
          NODE_ENV: "development",
          SHAREIT_WORKTREE: "1",
          STORAGE_BACKEND: "r2",
          R2_BUCKET: bucket,
          R2_ENDPOINT: server.url.origin,
          R2_ACCESS_KEY_ID: "fixture",
          R2_SECRET_ACCESS_KEY: "fixture",
          UPLOAD_DIR: uploads,
          INBOX_DIR: source,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    return { status: await proc.exited, errors: await proc.stderr.text() };
  }
  try {
    await Bun.write(join(uploads, "sites", "example", "a b.txt"), "original");
    await Bun.write(join(inbox, "plans", "plan.html"), "plan");
    expect((await copy("shareit-prod")).status).not.toBe(0);
    expect(writes).toBe(0);
    const result = await copy();
    expect(result.status, result.errors).toBe(0);
    expect([...objects.keys()].sort()).toEqual([
      "/shareit-test/inbox/plans/plan.html",
      "/shareit-test/uploads/sites/example/a b.txt",
    ]);
    expect((await copy()).status).toBe(0);
    expect(writes).toBe(2);
    await Bun.write(join(inbox, "plans", "plan.html"), "updated");
    const conflict = await copy();
    expect(conflict.status).not.toBe(0);
    expect(conflict.errors).toContain("Checksum mismatch");
    expect(writes).toBe(2);
    // A separately configured inbox uses the same keys as a nested one.
    const separate = join(root, "mail");
    await rm(inbox, { recursive: true });
    await Bun.write(join(separate, "plans", "plan.html"), "plan");
    expect((await copy("shareit-test", separate)).status).toBe(0);
    expect(writes).toBe(2);
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});

test("R2 public routes sign eligible objects only after access checks", async () => {
  const root = await mkdtemp(join(tmpdir(), "shareit-downloads-"));
  try {
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", join(import.meta.dir, "scripts/test-downloads.ts")],
      {
        env: {
          NODE_ENV: "development",
          SHAREIT_WORKTREE: "1",
          DB_PATH: join(root, "test.db"),
          AUTO_TAGS: "off",
        },
        stderr: "inherit",
      },
    );
    expect(await child.exited).toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
