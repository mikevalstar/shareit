// Imported by share-api.test.ts after it has configured and migrated the throwaway DB.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { newId, newPlanSlug } from "@/lib/ids";
import {
  cleanupPlanState,
  DOC_MAX_BYTES,
  dbRequest,
  PLAN_DATA_MAX_BYTES,
  PLAN_MAX_DOCS,
  planDocStats,
  runDbRequest,
  wipePlanData,
} from "@/lib/plan-data";

describe("plan document store", () => {
  let id: string;
  beforeEach(async () => {
    id = newId();
    await db
      .insert(schema.plans)
      .values({ id, slug: newPlanSlug(), title: "Store test", size: 0, storagePath: "unused" })
      .run();
  });
  afterEach(async () => {
    cleanupPlanState(id);
    await db.delete(schema.plans).where(eq(schema.plans.id, id)).run();
  });

  test("checks document and filter depth before recursive parsing", async () => {
    const nested = (n: number) => JSON.parse(`${"[".repeat(n)}0${"]".repeat(n)}`);
    const set = (n: number) =>
      dbRequest.safeParse({ op: "set", path: "rows/a", data: { items: nested(n) } });
    expect((await set(31)).success).toBe(true);
    expect((await set(32)).success).toBe(false);
    const query = { op: "query", path: "rows", where: [["items", "==", nested(500)]] };
    expect(dbRequest.safeParse(query).success).toBe(false);
  });

  test("a rejected write cannot reserve a lease and a wipe releases active leases", async () => {
    const lease = { op: "acquire", path: "locks/a", holder: "first" } as const;
    const data = { value: "x".repeat(DOC_MAX_BYTES) };
    await assert.rejects(async () => await runDbRequest(id, "a", { ...lease, data }), {
      code: "invalid_argument",
    });
    expect(await runDbRequest(id, "b", { ...lease, holder: "other" })).toMatchObject({
      acquired: true,
    });
    expect(await runDbRequest(id, "a", lease)).toMatchObject({ acquired: false });
    await wipePlanData(id);
    expect(await runDbRequest(id, "a", lease)).toMatchObject({ acquired: true });
  });

  test("concurrent edits merge and only one competing lease succeeds", async () => {
    await runDbRequest(id, "a", { op: "set", path: "rows/a", data: {} });
    await Promise.all(
      ["a", "b"].map((client) =>
        runDbRequest(id, client, { op: "update", path: "rows/a", data: { [client]: true } }),
      ),
    );
    expect(await runDbRequest(id, "a", { op: "get", path: "rows/a" })).toMatchObject({
      data: { a: true, b: true },
    });
    const claims = await Promise.all(
      ["a", "b"].map((holder) =>
        runDbRequest(id, holder, { op: "acquire", path: "locks/a", holder, data: { holder } }),
      ),
    );
    expect(claims).toMatchObject([{ acquired: true }, { acquired: false }]);
  });

  test("the active lease limit still allows renewals", async () => {
    const acquire = async (n: number) =>
      await runDbRequest(id, String(n % 2), { op: "acquire", path: `locks/${n}`, holder: "a" });
    for (let n = 0; n < 256; n++) await acquire(n);
    await assert.rejects(async () => await acquire(256), { code: "resource_exhausted" });
    expect(await acquire(0)).toMatchObject({ acquired: true });
  });

  test("the document count cap permits replacement but rejects additional empty rows", async () => {
    const set = async (n: number) =>
      await runDbRequest(id, String(n % 5), { op: "set", path: `rows/${n}`, data: {} });
    for (let n = 0; n < PLAN_MAX_DOCS; n++) await set(n);
    await assert.rejects(async () => await set(PLAN_MAX_DOCS), { code: "quota_exceeded" });
    await set(0);
    expect((await planDocStats(id)).total).toBe(PLAN_MAX_DOCS);
  });

  test("charges document and collection paths and only the difference on replacement", async () => {
    const set = async (path: string, bytes: number) => {
      const data = { x: "x".repeat(bytes - JSON.stringify({ x: "" }).length) };
      await runDbRequest(id, "a", { op: "set", path, data });
    };
    await set("rows/a", DOC_MAX_BYTES);
    expect((await planDocStats(id)).used).toBe(DOC_MAX_BYTES + "rows/a".length + "rows".length);
    for (let i = 1; i < Math.floor(PLAN_DATA_MAX_BYTES / DOC_MAX_BYTES); i++) {
      await set(`rows/${i}`, DOC_MAX_BYTES);
    }
    await set(
      "rows/b",
      PLAN_DATA_MAX_BYTES - (await planDocStats(id)).used - "rows/b".length - "rows".length,
    );
    expect((await planDocStats(id)).used).toBe(PLAN_DATA_MAX_BYTES);
    await assert.rejects(async () => await set("rows/c", 100), { code: "quota_exceeded" });
    await set("rows/a", 100);
    await set("rows/c", 100);
  });

  test("separate client and aggregate budgets apply to reads and writes", async () => {
    const lease = { op: "acquire", path: "locks/a", holder: "first" } as const;
    const read = { op: "get", path: "rows/a" } as const;
    for (const [op, perClient] of [
      [lease, 240],
      [read, 1200],
    ] as const) {
      for (let n = 0; n < 5; n++) {
        for (let i = 0; i < perClient; i++) await runDbRequest(id, String(n), op);
        await assert.rejects(async () => await runDbRequest(id, String(n), op), {
          code: "resource_exhausted",
        });
      }
      await assert.rejects(async () => await runDbRequest(id, "sixth", op), {
        code: "resource_exhausted",
      });
    }
  });

  test("a query pays for the data scanned even when no document matches", async () => {
    const data = { value: "x".repeat(65536) };
    await runDbRequest(id, "a", { op: "set", path: "rows/a", data });
    const read = { op: "get", path: "rows/missing" } as const;
    for (let i = 0; i < 1198; i++) await runDbRequest(id, "a", read);
    const result = await runDbRequest(id, "a", {
      op: "query",
      path: "rows",
      where: [["value", "==", "other"]],
    });
    expect(result).toEqual({ docs: [] });
    await assert.rejects(async () => await runDbRequest(id, "a", read), {
      code: "resource_exhausted",
    });
  });
});
