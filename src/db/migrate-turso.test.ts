import { expect, test } from "bun:test";
import { createClient } from "@libsql/client";
import { migrateTurso } from "./migrate-turso";

test("Turso migration skips FTS5 and keeps search metadata current on edits", async () => {
  const client = createClient({ url: "file::memory:" });
  try {
    await migrateTurso(client);
    await migrateTurso(client);
    expect(
      (await client.execute("SELECT name FROM sqlite_schema WHERE name='share_fts'")).rows,
    ).toHaveLength(0);
    await client.batch([
      "INSERT INTO shortlinks(id, slug, target) VALUES ('1','demo','https://example.org')",
      "INSERT INTO resource_tags(kind,resource,tag,source) VALUES ('links','1','rust','agent')",
      "UPDATE shortlinks SET title='New title' WHERE id='1'",
    ]);
    const { rows } = await client.execute("SELECT label,tags FROM search_items");
    expect(rows[0]?.label).toBe("New title");
    expect(rows[0]?.tags).toBe("rust");
    await client.execute("DELETE FROM shortlinks WHERE id='1'");
    expect((await client.execute("SELECT * FROM search_items")).rows).toHaveLength(0);
  } finally {
    client.close();
  }
});
