import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";

/* The document store behind dynamic plans: a close copy of Claude's `claude.use("db")`, minus access
   rules. The browser half is src/assets/plan-runtime.js; both speak the RPC parsed by `dbRequest`. */

export const DOC_MAX_BYTES = 100 * 1024;
export const PLAN_DATA_MAX_BYTES = 5 * 1024 * 1024;
const MAX_DEPTH = 32;
// Collections fit the query API's maximum result size, including unfiltered subscriptions.
export const PLAN_MAX_DOCS = 1000;
const MAX_LEASES = 256;
const MAX_BUDGETS = 10_000;
const CLIENT_LIMITS = { reads: 1200, writes: 240 };
const PLAN_LIMITS = { reads: 6000, writes: 1200 };

type DbErrorCode = "invalid_argument" | "quota_exceeded" | "resource_exhausted" | "unavailable";

export class DbError extends Error {
  constructor(
    readonly code: DbErrorCode,
    message: string,
  ) {
    super(message);
  }
}

type Json = z.infer<ReturnType<typeof z.json>>;
export type DocBody = { [field: string]: Json };

const SEGMENT = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

/* Same grammar the runtime enforces when a ref is built; checked again here because anyone can
   call the endpoint. Even segment counts are documents, odd ones collections. */
function validPath(path: string, kind: "doc" | "collection") {
  const parts = path.split("/");
  return (
    parts.length <= 16 &&
    Buffer.byteLength(path) <= 1000 &&
    parts.every((p) => SEGMENT.test(p) && p !== "." && p !== "..") &&
    (parts.length % 2 === 0) === (kind === "doc")
  );
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

const OPS = ["==", "!=", "<", "<=", ">", ">=", "in", "not-in", "array-contains"] as const;
type Filter = [field: string, op: (typeof OPS)[number], value: Json];

const docPath = z.string().refine((p) => validPath(p, "doc"), "Invalid document path");
// Validate the JSON.parse result with a depth guard *before* descending into each
// container. A recursive schema followed by a depth check could exhaust the stack.
function validJson(value: unknown, depth = 0): value is Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value !== "object") return Number.isFinite(value);
  if (depth >= MAX_DEPTH || Object.hasOwn(value, "__proto__")) return false;
  for (const child of Object.values(value)) {
    if (!validJson(child, depth + 1)) return false;
  }
  return true;
}

const body = z.custom<DocBody>(
  (v) => v !== null && typeof v === "object" && !Array.isArray(v) && validJson(v),
  "Expected a JSON object with at most 32 levels",
);
const filterValue = z.custom<Json>((v) => validJson(v), "Invalid or deeply nested filter value");
const filters = z
  .custom<unknown[]>((v) => Array.isArray(v) && v.length <= 10, "Expected at most 10 filters")
  .pipe(z.array(z.tuple([z.string().min(1), z.enum(OPS), filterValue])));

export const dbRequest = z.discriminatedUnion("op", [
  z.object({ op: z.literal("get"), path: docPath }),
  z.object({ op: z.literal("set"), path: docPath, data: body }),
  z.object({ op: z.literal("update"), path: docPath, data: body }),
  z.object({ op: z.literal("delete"), path: docPath }),
  z.object({
    op: z.literal("query"),
    path: z.string().refine((p) => validPath(p, "collection"), "Invalid collection path"),
    where: filters.default([]),
    orderBy: z.tuple([z.string().min(1), z.enum(["asc", "desc"])]).optional(),
    limit: z.number().int().min(1).max(PLAN_MAX_DOCS).optional(),
  }),
  z.object({
    op: z.literal("acquire"),
    path: docPath,
    holder: z.string().min(1).max(200),
    ttlMs: z.number().optional(),
    data: body.optional(),
  }),
]);
export type DbRequest = z.infer<typeof dbRequest>;

function measure(data: DocBody) {
  const text = JSON.stringify(data);
  const size = Buffer.byteLength(text);
  if (size > DOC_MAX_BYTES) {
    throw new DbError(
      "invalid_argument",
      `Document is ${size} bytes; the limit is ${DOC_MAX_BYTES}`,
    );
  }
  return { text, size };
}

const at = (planId: string, path: string) =>
  and(eq(schema.planDocs.planId, planId), eq(schema.planDocs.path, path));

export async function getDoc(planId: string, path: string): Promise<DocBody | undefined> {
  const row = await db
    .select({ data: schema.planDocs.data })
    .from(schema.planDocs)
    .where(at(planId, path))
    .get();
  return row ? JSON.parse(row.data) : undefined;
}

// Paths are ASCII. Charge the path and stored collection as well as JSON, even for
// documents written before path accounting was introduced.
const docsTable = schema.planDocs;
const storedBytes = sql<number>`${docsTable.size} + length(${docsTable.path}) + length(${docsTable.collection})`;
const stats = {
  total: sql<number>`count(*)`,
  used: sql<number>`coalesce(sum(${storedBytes}), 0)`,
};

export async function planDocStats(planId: string) {
  return (await db.select(stats).from(docsTable).where(eq(docsTable.planId, planId)).get())!;
}

async function write(planId: string, path: string, data: DocBody) {
  const { text, size } = measure(data);
  await db.transaction(async (tx) => {
    const usage = (await tx
      .select({
        ...stats,
        previous: sql<
          number | null
        >`max(case when ${docsTable.path} = ${path} then ${docsTable.size} end)`,
      })
      .from(docsTable)
      .where(eq(docsTable.planId, planId))
      .get())!;
    const added =
      usage.previous === null ? size + path.length + parentOf(path).length : size - usage.previous;
    if (
      (usage.previous === null && usage.total >= PLAN_MAX_DOCS) ||
      (added > 0 && usage.used + added > PLAN_DATA_MAX_BYTES)
    ) {
      throw new DbError(
        "quota_exceeded",
        "This plan's data is full; delete documents to make room",
      );
    }
    const values = { data: text, size, updatedAt: new Date() };
    await tx
      .insert(schema.planDocs)
      .values({ planId, path, collection: parentOf(path), ...values })
      .onConflictDoUpdate({ target: [schema.planDocs.planId, schema.planDocs.path], set: values })
      .run();
  });
  notify(planId, path);
}

/* Nested objects merge; anything else (arrays included) replaces the field. */
function merge(base: DocBody, patch: DocBody): DocBody {
  const out: DocBody = Object.assign(Object.create(null), base);
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isObject(value) && isObject(current) ? merge(current, value) : (value as Json);
  }
  return out;
}
const isObject = (v: Json | undefined): v is DocBody =>
  v !== null && typeof v === "object" && !Array.isArray(v);

async function updateDoc(planId: string, path: string, patch: DocBody) {
  const current = await getDoc(planId, path);
  if (!current) throw new DbError("invalid_argument", `update needs an existing document: ${path}`);
  await write(planId, path, merge(current, patch));
}

async function deleteDoc(planId: string, path: string) {
  await db.delete(schema.planDocs).where(at(planId, path)).run();
  notify(planId, path);
}

/* Firestore compares values of the same type; mismatched types never satisfy a range filter. */
function compare(a: Json | undefined, b: Json | undefined): number | undefined {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return undefined;
}
const fieldValue = (data: DocBody, key: string) =>
  Object.hasOwn(data, key) ? data[key] : undefined;

// Precompute filter constants once. In particular, never serialize a large operand
// once per array element or serialize an entire field once per "in" candidate.
function predicate([field, op, value]: Filter) {
  if (op === "in" || op === "not-in") {
    if (!Array.isArray(value) || value.length > 30) {
      throw new DbError("invalid_argument", `"${op}" needs an array of at most 30 values`);
    }
    const choices = new Set(value.map((x) => JSON.stringify(x)));
    return (data: DocBody) => {
      const v = fieldValue(data, field);
      return v !== undefined && choices.has(JSON.stringify(v)) === (op === "in");
    };
  }
  const expected = JSON.stringify(value);
  return (data: DocBody) => {
    const v = fieldValue(data, field);
    if (v === undefined) return false;
    if (op === "==") return JSON.stringify(v) === expected;
    if (op === "!=") return JSON.stringify(v) !== expected;
    if (op === "array-contains") {
      return Array.isArray(v) && v.some((x) => JSON.stringify(x) === expected);
    }
    const c = compare(v, value);
    if (c === undefined) return false;
    return op === "<" ? c < 0 : op === "<=" ? c <= 0 : op === ">" ? c > 0 : c >= 0;
  };
}

type QueryRequest = Extract<DbRequest, { op: "query" }>;

export async function queryDocs(
  planId: string,
  q: Omit<QueryRequest, "op">,
  charge?: (units: number) => void,
) {
  const filters = q.where.map(predicate);
  const limit = q.limit ?? PLAN_MAX_DOCS;
  const simple = !q.orderBy && filters.length === 0;
  const rows = await db
    .select({ path: docsTable.path, data: docsTable.data, size: docsTable.size })
    .from(docsTable)
    .where(and(eq(docsTable.planId, planId), eq(docsTable.collection, q.path)))
    .orderBy(docsTable.path)
    .limit(simple ? limit : PLAN_MAX_DOCS)
    .all();
  const scanned = rows.reduce((bytes, row) => bytes + row.size, 0);
  charge?.(Math.floor(scanned / 65536));
  const docs = [];
  for (const row of rows) {
    const data = JSON.parse(row.data) as DocBody;
    if (filters.every((filter) => filter(data))) {
      docs.push({ id: row.path.slice(q.path.length + 1), data });
      if (!q.orderBy && docs.length === limit) break;
    }
  }
  if (!q.orderBy) return docs;

  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const [field, dir] = q.orderBy;
  docs.sort((a, b) => {
    const va = fieldValue(a.data, field);
    const vb = fieldValue(b.data, field);
    if (va === undefined || vb === undefined) {
      // Missing fields sort last in either direction.
      return va === vb ? byId(a, b) : va === undefined ? 1 : -1;
    }
    const c = compare(va, vb) ?? 0;
    return (dir === "desc" ? -c : c) || byId(a, b);
  });
  return docs.slice(0, limit);
}

/* Leases are cooperative and short-lived, so memory is enough: a restart frees them all. */
type Lease = { holder: string; expiresAt: number };
const leases = new Map<string, Map<string, Lease>>();

function pruneLeases(entries: Map<string, Lease>, now: number) {
  for (const [path, lease] of entries) if (lease.expiresAt <= now) entries.delete(path);
}

async function acquire(planId: string, req: Extract<DbRequest, { op: "acquire" }>) {
  const entries = leases.get(planId) ?? new Map<string, Lease>();
  const now = Date.now();
  const held = entries.get(req.path);
  if (held && held.expiresAt > now && held.holder !== req.holder) {
    return { acquired: false, expiresAt: new Date(held.expiresAt).toISOString() };
  }
  if (!held && entries.size >= MAX_LEASES) {
    pruneLeases(entries, now);
    if (entries.size >= MAX_LEASES)
      throw new DbError("resource_exhausted", "Too many active leases");
  }
  const ttl = Math.min(600_000, Math.max(1000, req.ttlMs || 30_000));
  const lease = { holder: req.holder, expiresAt: now + ttl };
  // A failed write must not acquire or extend a lease.
  if (req.data)
    await write(planId, req.path, merge((await getDoc(planId, req.path)) ?? {}, req.data));
  entries.set(req.path, lease);
  leases.set(planId, entries);
  return {
    acquired: true,
    expiresAt: new Date(lease.expiresAt).toISOString(),
    holder: lease.holder,
  };
}

type Budget = { expiresAt: number; reads: number; writes: number };
const budgets = new Map<string, Budget>();

setInterval(() => {
  const now = Date.now();
  for (const [id, entries] of leases) {
    pruneLeases(entries, now);
    if (entries.size === 0) leases.delete(id);
  }
  for (const [key, budget] of budgets) if (budget.expiresAt <= now) budgets.delete(key);
}, 60_000).unref();

function budgetFor(key: string) {
  const now = Date.now();
  const current = budgets.get(key);
  if (current && current.expiresAt > now) return current;
  if (!current && budgets.size >= MAX_BUDGETS) {
    throw new DbError("resource_exhausted", "Too many active clients");
  }
  const budget = { expiresAt: now + 60_000, reads: 0, writes: 0 };
  budgets.set(key, budget);
  return budget;
}

// Serialize read-modify-write operations and cooperative leases within this server.
const pending = new Map<string, Promise<void>>();
async function serialize<T>(planId: string, run: () => Promise<T>) {
  const previous = pending.get(planId);
  const { promise, resolve } = Promise.withResolvers<void>();
  pending.set(planId, promise);
  try {
    await previous;
    return await run();
  } finally {
    resolve();
    if (pending.get(planId) === promise) pending.delete(planId);
  }
}

export async function runDbRequest(planId: string, client: string, req: DbRequest) {
  const kind = req.op === "get" || req.op === "query" ? "reads" : "writes";
  const plan = budgetFor(planId);
  const visitor = budgetFor(`${planId}\n${client}`);
  const charge = (units: number) => {
    if (visitor[kind] + units > CLIENT_LIMITS[kind]) {
      visitor[kind] = CLIENT_LIMITS[kind];
      throw new DbError("resource_exhausted", `Too many ${kind}; slow down`);
    }
    if (plan[kind] + units > PLAN_LIMITS[kind]) {
      plan[kind] = PLAN_LIMITS[kind];
      throw new DbError("resource_exhausted", `Too many ${kind} for this plan; slow down`);
    }
    visitor[kind] += units;
    plan[kind] += units;
  };
  charge(1);
  if (req.op === "query") return { docs: await queryDocs(planId, req, charge) };
  if (req.op === "get") {
    const data = await getDoc(planId, req.path);
    return data ? { exists: true, data } : { exists: false };
  }
  return serialize(planId, async () => {
    switch (req.op) {
      case "set":
        await write(planId, req.path, req.data);
        return { ok: true };
      case "update":
        await updateDoc(planId, req.path, req.data);
        return { ok: true };
      case "delete":
        await deleteDoc(planId, req.path);
        return { ok: true };
      case "acquire":
        return acquire(planId, req);
    }
  });
}

/* Live updates: open event streams hear the path of every write to their plan. */
const listeners = new Map<string, Set<(path: string) => void>>();

function notify(planId: string, path: string) {
  for (const listener of listeners.get(planId) ?? []) listener(path);
}

export function onPlanChange(planId: string, listener: (path: string) => void) {
  const set = listeners.get(planId) ?? new Set();
  listeners.set(planId, set.add(listener));
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(planId);
  };
}

export function listPlanDocs(planId: string, limit = PLAN_MAX_DOCS, offset = 0) {
  return db
    .select({
      path: docsTable.path,
      data: docsTable.data,
      size: storedBytes,
      updatedAt: docsTable.updatedAt,
    })
    .from(schema.planDocs)
    .where(eq(schema.planDocs.planId, planId))
    .orderBy(schema.planDocs.path)
    .limit(limit)
    .offset(offset)
    .all();
}

export function wipePlanData(planId: string) {
  return serialize(planId, async () => {
    const paths = await db
      .delete(schema.planDocs)
      .where(eq(schema.planDocs.planId, planId))
      .returning({ path: schema.planDocs.path })
      .all();
    leases.delete(planId);
    for (const { path } of paths) notify(planId, path);
  });
}

export function cleanupPlanState(planId: string) {
  listeners.delete(planId);
  leases.delete(planId);
  budgets.delete(planId);
  for (const key of budgets.keys()) if (key.startsWith(`${planId}\n`)) budgets.delete(key);
}
