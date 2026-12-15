import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The real HTTP server needs its own module cache, environment, and database.
test("dynamic plans isolate data, edits and live subscriptions over localhost", async () => {
  const dir = await mkdtemp(join(tmpdir(), "shareit-localhost-"));
  try {
    const child = Bun.spawn(
      [process.execPath, join(import.meta.dir, "scripts/test-plan-isolation.ts"), dir],
      {
        stderr: "inherit",
        timeout: 15_000,
      },
    );
    expect(await child.exited).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);
