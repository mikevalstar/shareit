import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { prepareSnapshot } from "@/scripts/transfer";

test("Turso snapshot includes committed WAL data and leaves SQLite search intact on the source", () => {
  const directory = mkdtempSync(join(tmpdir(), "shareit-transfer-"));
  try {
    const source = join(directory, "source.db");
    const output = join(directory, "snapshot.db");
    using original = new Database(source);
    original.exec("PRAGMA journal_mode=WAL");
    migrate(drizzle(original), { migrationsFolder: join(import.meta.dir, "../drizzle") });
    original.exec(
      "INSERT INTO shortlinks (id,slug,target) VALUES ('test','walking','https://example.org')",
    );
    expect(() => prepareSnapshot(source, source)).toThrow("fresh destination");
    prepareSnapshot(source, output);
    expect(() => prepareSnapshot(source, output)).toThrow("fresh destination");
    expect(statSync(output).mode & 0o777).toBe(0o600);
    expect(
      original.query("SELECT slug FROM share_fts WHERE share_fts MATCH 'alk'").values(),
    ).toEqual([["walking"]]);
    expect(existsSync(output + "-wal")).toBe(false);
    using snapshot = new Database(output);
    expect(snapshot.query("PRAGMA journal_mode").values()).toEqual([["wal"]]);
    expect(
      snapshot.query("SELECT name FROM sqlite_master WHERE sql LIKE '%share_fts%'").all(),
    ).toEqual([]);
    for (const table of [
      "shortlinks",
      "search_items",
      "__drizzle_migrations",
      "tag_jobs",
      "tags",
    ]) {
      const sql = `SELECT * FROM ${table} ORDER BY rowid`;
      expect(snapshot.query(sql).values()).toEqual(original.query(sql).values());
    }
    snapshot.exec("UPDATE shortlinks SET slug='cycling'");
    expect(snapshot.query("SELECT slug FROM search_items").values()).toEqual([["cycling"]]);

    original.exec(
      "PRAGMA foreign_keys=OFF; INSERT INTO resource_tags VALUES ('links','test','nonexistent','manual')",
    );
    const invalid = join(directory, "invalid.db");
    expect(() => prepareSnapshot(source, invalid)).toThrow("broken references");
    expect(existsSync(invalid)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
