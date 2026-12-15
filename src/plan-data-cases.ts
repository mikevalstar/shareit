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
  beforeEach(() => {
    id = newId();
    db.insert(schema.plans)
      .values({ id, slug: newPlanSlug(), title: "Store test", size: 0, storagePath: "unused" })
      .run();
  });
  afterEach(() => {
    cleanupPlanState(id);
    db.delete(schema.plans).where(eq(schema.plans.id, id)).run();
  });

  test("checks document and filter depth before recursive parsing", () => {
    const nested = (n: number) => JSON.parse(`${"[".repeat(n)}0${"]".repeat(n)}`);
    const set = (n: number) =>
      dbRequest.safeParse({ op: "set", path: "rows/a", data: { items: nested(n) } });
    expect(set(31).success).toBe(true);
    expect(set(32).success).toBe(false);
    const query = { op: "query", path: "rows", where: [["items", "==", nested(500)]] };
    expect(dbRequest.safeParse(query).success).toBe(false);
  });

  test("a rejected write cannot reserve a lease and a wipe releases active leases", () => {
    const lease = { op: "acquire", path: "locks/a", holder: "first" } as const;
    const data = { value: "x".repeat(DOC_MAX_BYTES) };
    assert.throws(() => runDbRequest(id, "a", { ...lease, data }), { code: "invalid_argument" });
    expect(runDbRequest(id, "b", { ...lease, holder: "other" })).toMatchObject({ acquired: true });
    expect(runDbRequest(id, "a", lease)).toMatchObject({ acquired: false });
    wipePlanData(id);
    expect(runDbRequest(id, "a", lease)).toMatchObject({ acquired: true });
  });

  test("the active lease limit still allows renewals", () => {
    const acquire = (n: number) =>
      runDbRequest(id, String(n % 2), { op: "acquire", path: `locks/${n}`, holder: "a" });
    for (let n = 0; n < 256; n++) acquire(n);
    assert.throws(() => acquire(256), { code: "resource_exhausted" });
    expect(acquire(0)).toMatchObject({ acquired: true });
  });

  test("the document count cap permits replacement but rejects additional empty rows", () => {
    const set = (n: number) =>
      runDbRequest(id, String(n % 5), { op: "set", path: `rows/${n}`, data: {} });
    for (let n = 0; n < PLAN_MAX_DOCS; n++) set(n);
    assert.throws(() => set(PLAN_MAX_DOCS), { code: "quota_exceeded" });
    set(0);
    expect(planDocStats(id).total).toBe(PLAN_MAX_DOCS);
  });

  test("charges document and collection paths and only the difference on replacement", () => {
    const set = (path: string, bytes: number) => {
      const data = { x: "x".repeat(bytes - JSON.stringify({ x: "" }).length) };
      runDbRequest(id, "a", { op: "set", path, data });
    };
    set("rows/a", DOC_MAX_BYTES);
    expect(planDocStats(id).used).toBe(DOC_MAX_BYTES + "rows/a".length + "rows".length);
    for (let i = 1; i < Math.floor(PLAN_DATA_MAX_BYTES / DOC_MAX_BYTES); i++) {
      set(`rows/${i}`, DOC_MAX_BYTES);
    }
    set("rows/b", PLAN_DATA_MAX_BYTES - planDocStats(id).used - "rows/b".length - "rows".length);
    expect(planDocStats(id).used).toBe(PLAN_DATA_MAX_BYTES);
    assert.throws(() => set("rows/c", 100), { code: "quota_exceeded" });
    set("rows/a", 100);
    set("rows/c", 100);
  });

  test("separate client and aggregate budgets apply to reads and writes", () => {
    const lease = { op: "acquire", path: "locks/a", holder: "first" } as const;
    const read = { op: "get", path: "rows/a" } as const;
    for (const [op, perClient] of [
      [lease, 240],
      [read, 1200],
    ] as const) {
      for (let n = 0; n < 5; n++) {
        for (let i = 0; i < perClient; i++) runDbRequest(id, String(n), op);
        assert.throws(() => runDbRequest(id, String(n), op), { code: "resource_exhausted" });
      }
      assert.throws(() => runDbRequest(id, "sixth", op), { code: "resource_exhausted" });
    }
  });

  test("a query pays for the data scanned even when no document matches", () => {
    const data = { value: "x".repeat(65536) };
    runDbRequest(id, "a", { op: "set", path: "rows/a", data });
    const read = { op: "get", path: "rows/missing" } as const;
    for (let i = 0; i < 1198; i++) runDbRequest(id, "a", read);
    const result = runDbRequest(id, "a", {
      op: "query",
      path: "rows",
      where: [["value", "==", "other"]],
    });
    expect(result).toEqual({ docs: [] });
    assert.throws(() => runDbRequest(id, "a", read), { code: "resource_exhausted" });
  });
});
