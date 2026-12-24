// Run with bun test src/plan-isolation.test.ts. The parent removes all test files on exit.
import assert from "node:assert/strict";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";

const dir = process.argv[2];
assert(dir, "Expected the temporary test directory");
const adminKey = crypto.randomUUID();
process.env.DB_PATH = join(dir, "test.db");
process.env.UPLOAD_DIR = join(dir, "uploads");
process.env.INBOX_DIR = join(dir, "inbox");
process.env.ADMIN_API_KEY = adminKey;
process.env.ADMIN_PASSWORD_HASH = "";

process.env.STORAGE_BACKEND = "disk";
delete process.env.TURSO_DB_URL;
delete process.env.TURSO_DB_TOKEN;
const { db } = await import("@/db");
await migrate(db, { migrationsFolder: join(import.meta.dir, "../../drizzle") });
const { getOrCreateShareKey } = await import("@/lib/share-key");
const shareKey = await getOrCreateShareKey();

// Bind first so the app generates links for the OS-assigned port.
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () => new Response(null, { status: 503 }),
});
const origin = server.url.origin;
process.env.PORT = String(server.port);
process.env.PUBLIC_URL = origin;
const app = (await import("@/index")).default;
server.reload({ fetch: app.fetch });

type Plan = { slug: string; url: string; dataUrl: string; updateUrl: string };
const publish = { "X-Share-Key": shareKey, "Content-Type": "application/json" };
async function create(password?: string) {
  const res = await fetch(`${origin}/api/plans`, {
    method: "POST",
    headers: publish,
    body: JSON.stringify({ dynamic: true, html: "<title>Board</title>", password }),
  });
  assert.equal(res.status, 201);
  const plan = (await res.json()) as Plan;
  for (const url of [plan.url, plan.dataUrl, plan.updateUrl])
    assert.equal(new URL(url).origin, origin);
  return plan;
}

async function open(plan: Plan, password?: string) {
  const headers = new Headers();
  if (password) {
    const locked = await fetch(plan.url);
    assert.equal(locked.status, 401);
    assert(!(await locked.text()).includes('"token":'));
    const unlock = await fetch(plan.url, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ password }),
    });
    assert.equal(unlock.status, 303);
    const cookie = unlock.headers.get("set-cookie")?.split(";")[0];
    assert(cookie);
    headers.set("cookie", cookie);
  }
  headers.set("Origin", "null");
  const page = await fetch(plan.url, { headers });
  assert(!page.headers.has("access-control-allow-origin"), "Other plans could read the HTML token");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert(!html.includes(shareKey));
  const token = html.match(/"token":"([^"]+)"/)?.[1];
  assert(token, "Missing plan token");
  return token;
}

const read = { op: "get", path: "rows/a" };
const write = { op: "set", path: read.path, data: { private: true } };
const bearer = (token: string) => ({ Authorization: `Bearer ${token}`, Origin: "null" });
const rpc = (plan: Plan, token: string, body: unknown = read) =>
  fetch(plan.dataUrl, { method: "POST", headers: bearer(token), body: JSON.stringify(body) });
const patch = (plan: Plan, body: unknown) =>
  fetch(plan.updateUrl, {
    method: "PATCH",
    headers: publish,
    body: JSON.stringify(body),
  });

async function checkIsolation() {
  const first = await create();
  const other = await create();
  const locked = await create("initial password");
  const firstToken = await open(first);
  const otherToken = await open(other);
  const lockedToken = await open(locked, "initial password");
  await checkPreflight(first, locked);
  await checkViewers(first, firstToken, other, otherToken, locked, lockedToken);
  await checkRevocation(locked, lockedToken);
  await checkEditing(locked);
  await checkAdminData(first, firstToken);
  const stream = await fetch(`${other.dataUrl}/events`, {
    headers: publish,
    signal: AbortSignal.timeout(5000),
  });
  const reader = stream.body!.getReader();
  assert(!(await reader.read()).done);
  const rotate = await fetch(`${origin}/admin/settings/key/regenerate`, {
    method: "POST",
    headers: { "X-Api-Key": adminKey },
    redirect: "manual",
  });
  assert.equal(rotate.status, 302);
  assert((await reader.read()).done);
  assert.equal(
    (await fetch(other.dataUrl, { method: "POST", headers: publish, body: JSON.stringify(read) }))
      .status,
    401,
  );
  assert.equal((await rpc(other, otherToken)).status, 200);
  // A changing, untrusted forwarding header must not reset the failure budget.
  process.env.PLAN_TRUSTED_PROXY = "";
  let throttled = false;
  for (let i = 0; i < 65; i++) {
    const denied = await fetch(i % 2 ? first.dataUrl : other.dataUrl, {
      method: "POST",
      headers: { "X-Forwarded-For": `192.0.2.${i}`, "X-Real-IP": `192.0.2.${i}` },
      body: "{}",
    });
    if (denied.status === 429) {
      throttled = true;
      break;
    }
    assert.equal(denied.status, 401);
  }
  assert(throttled);
  assert.equal(
    (
      await fetch(other.dataUrl, {
        method: "POST",
        headers: { "X-Share-Key": await getOrCreateShareKey() },
        body: JSON.stringify(read),
      })
    ).status,
    200,
  );
}

async function checkPreflight(first: Plan, locked: Plan) {
  // The HTML sandbox has an opaque origin. A bearer header requires a CORS preflight.
  for (const [url, method] of [
    [first.dataUrl, "POST"],
    [`${locked.dataUrl}/events`, "GET"],
  ] as const) {
    const res = await fetch(url, {
      method: "OPTIONS",
      headers: {
        Origin: "null",
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "authorization",
      },
    });
    assert(res.ok);
    assert(["null", "*"].includes(res.headers.get("access-control-allow-origin") ?? ""));
    assert(
      res.headers.get("access-control-allow-headers")?.toLowerCase().includes("authorization"),
    );
    assert(res.headers.get("access-control-allow-methods")?.includes(method));
  }
}

async function checkViewers(
  first: Plan,
  firstToken: string,
  other: Plan,
  otherToken: string,
  locked: Plan,
  lockedToken: string,
) {
  assert.equal((await rpc(locked, lockedToken, write)).status, 200);
  assert.deepEqual(await (await rpc(first, firstToken)).json(), { exists: false });
  for (const [plan, wrongToken] of [
    [first, otherToken],
    [other, firstToken],
    [locked, firstToken],
    [other, lockedToken],
  ] as const) {
    assert.equal((await rpc(plan, wrongToken)).status, 401);
    assert.equal((await rpc(plan, wrongToken, write)).status, 401);
    const stream = await fetch(`${plan.dataUrl}/events`, {
      headers: bearer(wrongToken),
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(stream.status, 401);
  }
  assert.deepEqual(await (await rpc(other, otherToken)).json(), { exists: false });
  assert.deepEqual(await (await rpc(locked, lockedToken)).json(), {
    exists: true,
    data: write.data,
  });
  for (const plan of [first, locked]) {
    const response = await fetch(plan.dataUrl, {
      method: "POST",
      headers: publish,
      body: JSON.stringify(read),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(
      await response.json(),
      plan === first ? { exists: false } : { exists: true, data: write.data },
    );
  }
}

async function checkEditing(locked: Plan) {
  const update = (headers: Record<string, string>) =>
    fetch(locked.updateUrl, {
      method: "PUT",
      headers,
      body: "<title>Revised board</title>",
    });
  assert.equal((await update({})).status, 401);
  assert.equal((await update({ "X-Share-Key": shareKey })).status, 200);
}

async function checkRevocation(locked: Plan, lockedToken: string) {
  const stream = await fetch(`${locked.dataUrl}/events`, {
    headers: bearer(lockedToken),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(stream.status, 200);
  const reader = stream.body!.getReader();
  assert.equal((await rpc(locked, lockedToken, { ...write, path: "rows/visible" })).status, 200);
  let before = "";
  while (!before.includes("rows/visible")) {
    const { value, done } = await reader.read();
    assert(!done, "Stream closed before the first change");
    before += new TextDecoder().decode(value);
  }
  assert.equal((await patch(locked, { password: "replacement password" })).status, 200);
  assert.equal((await rpc(locked, lockedToken)).status, 401);
  const fresh = await open(locked, "replacement password");
  assert.equal((await rpc(locked, fresh, { ...write, path: "rows/revoked" })).status, 200);
  let received = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    received += new TextDecoder().decode(value);
  }
  assert(!received.includes("rows/revoked"), "Revoked stream received a document path");
}

async function checkAdminData(first: Plan, firstToken: string) {
  const { PAGE_SIZE } = await import("@/lib/pagination");
  for (let n = 0; n <= PAGE_SIZE; n++) {
    const path = `rows/${String(n).padStart(4, "0")}`;
    assert.equal((await rpc(first, firstToken, { ...write, path })).status, 200);
  }
  assert.equal((await patch(first, { dynamic: false })).status, 200);
  const admin = { headers: { "X-Api-Key": adminKey } };
  const list = await (await fetch(`${origin}/admin/plans?q=${first.slug}`, admin)).text();
  const data = list.match(/href="(\/admin\/plans\/[^/"]+\/data)"/)?.[1];
  assert(data, "Missing data link while runtime is off");
  const denied = await fetch(origin + data, { redirect: "manual" });
  assert(!denied.ok && !(await denied.text()).includes("rows/0000"));
  const page = await (await fetch(origin + data, admin)).text();
  assert(page.includes(`Delete all ${PAGE_SIZE + 1} documents`));
  assert(page.includes("rows/0000") && page.includes(`${data}?page=2`));
  const next = await (await fetch(`${origin}${data}?page=2`, admin)).text();
  assert(
    !next.includes("rows/0000") && next.includes(`rows/${String(PAGE_SIZE).padStart(4, "0")}`),
  );
  assert.equal((await patch(first, { dynamic: true })).status, 200);
  assert.equal((await rpc(first, firstToken)).status, 401);
  const reopened = await open(first);
  assert.deepEqual(await (await rpc(first, reopened, { ...read, path: "rows/0000" })).json(), {
    exists: true,
    data: write.data,
  });
}

try {
  await checkIsolation();
} finally {
  await server.stop(true);
}
