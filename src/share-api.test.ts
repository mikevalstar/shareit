import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* Runs the real app against a throwaway database and upload dir. Env must be set before the
   app (and its db module) is imported, hence the dynamic imports. */
const dir = await mkdtemp(join(tmpdir(), "shareit-test-"));
process.env.DB_PATH = join(dir, "test.db");
process.env.UPLOAD_DIR = join(dir, "uploads");
process.env.INBOX_DIR = join(dir, "inbox");
process.env.ADMIN_API_KEY = "temporary-admin-test-key";
process.env.FILE_MAX_BYTES = "1024";
process.env.PUBLIC_URL = "https://share.test";

const { db } = await import("@/db");
const { migrate } = await import("drizzle-orm/bun-sqlite/migrator");
migrate(db, { migrationsFolder: join(import.meta.dir, "../drizzle") });
const { getOrCreateShareKey } = await import("@/lib/share-key");
const app = (await import("@/index")).default;

const SITE = "https://share.test";
let key = "";

beforeAll(() => {
  key = getOrCreateShareKey();
});
afterAll(() => rm(dir, { recursive: true, force: true }));

type Json = Record<string, unknown> & { error?: string };

async function call(
  method: string,
  path: string,
  init: { json?: unknown; form?: FormData; key?: string | null } = {},
) {
  const headers = new Headers();
  if (init.key !== null) headers.set("X-Share-Key", init.key ?? key);
  let body: RequestInit["body"];
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  } else if (init.form) {
    body = init.form;
  }
  const res = await app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
  return res;
}

async function json(res: Response) {
  return (await res.json()) as Json;
}

/* Public route as a visitor would hit it: no key, local path from the returned URL. */
const visit = (url: unknown) =>
  app.fetch(
    new Request(`http://localhost${new URL(String(url)).pathname}`, { redirect: "manual" }),
  );

function upload(name: string, content: string, type: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", new File([content], name, { type }));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
}

describe("share key", () => {
  const endpoints: [string, string][] = [
    ["POST", "/api/plans"],
    ["PATCH", "/api/plans/Ab3def4Gh5jk.html"],
    ["GET", "/api/polls"],
    ["GET", "/api/albums"],
    ["DELETE", "/api/albums/x/photos/y"],
    ["GET", "/api/sites"],
    ["POST", "/api/sites"],
    ["PUT", "/api/sites/x"],
    ["GET", "/api/sites/x"],
    ["PATCH", "/api/sites/x"],
    ["DELETE", "/api/sites/x"],
    ["GET", "/api/files"],
    ["POST", "/api/files"],
    ["GET", "/api/files/x"],
    ["PATCH", "/api/files/x"],
    ["GET", "/api/snippets"],
    ["POST", "/api/snippets"],
    ["GET", "/api/snippets/x"],
    ["PATCH", "/api/snippets/x"],
    ["GET", "/api/links"],
    ["POST", "/api/links"],
    ["GET", "/api/links/x"],
    ["PATCH", "/api/links/x"],
  ];
  for (const [method, path] of endpoints) {
    test(`${method} ${path} rejects a missing or wrong key`, async () => {
      expect((await call(method, path, { key: null })).status).toBe(401);
      const res = await call(method, path, { key: "share_wrong" });
      expect(res.status).toBe(401);
      expect((await json(res)).error).toContain("X-Share-Key");
    });
  }
});

describe("files API", () => {
  test("uploads, lists, reads, and serves the file", async () => {
    const res = await call("POST", "/api/files", {
      form: upload("report.pdf", "%PDF-1.4 fake", "application/pdf", { slug: "q3-report" }),
    });
    expect(res.status).toBe(201);
    const f = await json(res);
    expect(f).toMatchObject({
      slug: "q3-report",
      filename: "report.pdf",
      mime: "application/pdf",
      size: 13,
      expiresAt: null,
      expired: false,
      url: `${SITE}/f/q3-report`,
      apiUrl: `${SITE}/api/files/q3-report`,
    });

    const list = (await (await call("GET", "/api/files")).json()) as Json[];
    expect(list.map((x) => x.slug)).toContain("q3-report");
    expect(await json(await call("GET", "/api/files/q3-report"))).toMatchObject({
      slug: "q3-report",
    });

    const dl = await visit(f.url);
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("%PDF-1.4 fake");
    expect(dl.headers.get("content-type")).toBe("application/pdf");
    expect(dl.headers.get("content-security-policy")).toBe("sandbox");
    expect(dl.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("generates a slug when none is given", async () => {
    const f = await json(
      await call("POST", "/api/files", { form: upload("a.txt", "hi", "text/plain") }),
    );
    expect(f.slug).toMatch(/^[a-zA-Z0-9]{7}$/);
    expect(f.url).toBe(`${SITE}/f/${f.slug}`);
  });

  test("keeps client names and types from reaching the disk path", async () => {
    const f = await json(
      await call("POST", "/api/files", {
        form: upload("../../etc/passwd.sh\u0007", "x", "text/html; <script>"),
      }),
    );
    expect(f.filename).toBe("passwd.sh");
    expect(f.mime).toBe("application/octet-stream");
    const stored = await readdir(process.env.UPLOAD_DIR!);
    expect(stored.every((n) => /^[a-zA-Z0-9]{21}(\.[a-z0-9]+)?$/.test(n))).toBe(true);
  });

  test("validates input", async () => {
    expect((await call("POST", "/api/files", { form: new FormData() })).status).toBe(400);
    expect(
      (await call("POST", "/api/files", { form: upload("e.txt", "", "text/plain") })).status,
    ).toBe(400);
    const badSlug = await call("POST", "/api/files", {
      form: upload("a.txt", "x", "text/plain", { slug: "no spaces" }),
    });
    expect(badSlug.status).toBe(400);
    expect((await json(badSlug)).error).toStartWith("slug:");
    const badDate = await call("POST", "/api/files", {
      form: upload("a.txt", "x", "text/plain", { expiresAt: "tomorrow" }),
    });
    expect(badDate.status).toBe(400);
    expect((await call("POST", "/api/files", { json: { file: "x" } })).status).toBe(400);
  });

  test("rejects oversized uploads", async () => {
    const form = upload("large.txt", "x".repeat(1025), "text/plain");
    expect((await call("POST", "/api/files", { form })).status).toBe(413);
  });

  test("concurrent uploads with the same slug store only one file", async () => {
    const before = await readdir(process.env.UPLOAD_DIR!);
    const send = () =>
      call("POST", "/api/files", {
        form: upload("race.txt", "abc", "text/plain", { slug: "race" }),
      });
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await readdir(process.env.UPLOAD_DIR!)).toHaveLength(before.length + 1);
  });

  test("rejects a taken slug with 409", async () => {
    const res = await call("POST", "/api/files", {
      form: upload("b.txt", "x", "text/plain", { slug: "q3-report" }),
    });
    expect(res.status).toBe(409);
  });

  test("patches name, slug, and expiry; expired files stop serving", async () => {
    await call("POST", "/api/files", {
      form: upload("c.txt", "c", "text/plain", { slug: "patch-me" }),
    });
    expect(
      (await call("PATCH", "/api/files/patch-me", { json: { slug: "q3-report" } })).status,
    ).toBe(409);

    const renamed = await json(
      await call("PATCH", "/api/files/patch-me", {
        json: { slug: "renamed", filename: "notes.txt" },
      }),
    );
    expect(renamed).toMatchObject({
      slug: "renamed",
      filename: "notes.txt",
      url: `${SITE}/f/renamed`,
    });
    expect((await call("GET", "/api/files/patch-me")).status).toBe(404);

    const past = await json(
      await call("PATCH", "/api/files/renamed", { json: { expiresAt: "2020-01-01T00:00:00Z" } }),
    );
    expect(past).toMatchObject({ expired: true, expiresAt: "2020-01-01T00:00:00.000Z" });
    expect((await visit(renamed.url)).status).toBe(404);

    const revived = await json(
      await call("PATCH", "/api/files/renamed", { json: { expiresAt: null } }),
    );
    expect(revived.expired).toBe(false);
    expect((await visit(renamed.url)).status).toBe(200);
  });

  test("404s an unknown file", async () => {
    expect((await call("GET", "/api/files/nope")).status).toBe(404);
    expect((await call("PATCH", "/api/files/nope", { json: {} })).status).toBe(404);
  });
});

describe("snippets API", () => {
  const files = [
    { filename: "hello.ts", language: "ts", content: "console.log('hi')" },
    { content: "plain text" },
  ];

  test("creates, reads, lists, and renders a snippet", async () => {
    const res = await call("POST", "/api/snippets", {
      json: { title: "Hello", description: "Two files", slug: "hello", files },
    });
    expect(res.status).toBe(201);
    const s = await json(res);
    expect(s).toMatchObject({
      slug: "hello",
      title: "Hello",
      description: "Two files",
      expired: false,
      url: `${SITE}/s/hello`,
      apiUrl: `${SITE}/api/snippets/hello`,
      files: [
        { filename: "hello.ts", language: "ts", content: "console.log('hi')" },
        { filename: "file-2.txt", language: null, content: "plain text" },
      ],
    });
    expect(await json(await call("GET", "/api/snippets/hello"))).toMatchObject({ title: "Hello" });
    const list = (await (await call("GET", "/api/snippets")).json()) as Json[];
    expect(list.find((x) => x.slug === "hello")).toMatchObject({ url: `${SITE}/s/hello` });

    const page = await visit(s.url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("hello.ts");
  });

  test("validates input", async () => {
    const none = await call("POST", "/api/snippets", { json: { files: [] } });
    expect(none.status).toBe(400);
    expect((await json(none)).error).toStartWith("files:");
    expect(
      (await call("POST", "/api/snippets", { json: { files: [{ content: "  " }] } })).status,
    ).toBe(400);
    expect((await call("POST", "/api/snippets", { json: { slug: "a/b", files } })).status).toBe(
      400,
    );
    const notJson = await app.fetch(
      new Request("http://localhost/api/snippets", {
        method: "POST",
        headers: { "X-Share-Key": key },
        body: "x",
      }),
    );
    expect(notJson.status).toBe(400);
  });

  test("rejects a taken slug with 409", async () => {
    expect((await call("POST", "/api/snippets", { json: { slug: "hello", files } })).status).toBe(
      409,
    );
  });

  test("patches fields, replaces files, and expires", async () => {
    const keepFiles = await json(
      await call("PATCH", "/api/snippets/hello", { json: { title: null } }),
    );
    expect(keepFiles.title).toBeNull();
    expect((keepFiles.files as unknown[]).length).toBe(2);

    const replaced = await json(
      await call("PATCH", "/api/snippets/hello", {
        json: {
          slug: "hello-2",
          files: [{ filename: "main.py", language: "python", content: "print(1)" }],
        },
      }),
    );
    expect(replaced).toMatchObject({
      slug: "hello-2",
      url: `${SITE}/s/hello-2`,
      files: [{ filename: "main.py", language: "python", content: "print(1)" }],
    });

    const expired = await json(
      await call("PATCH", "/api/snippets/hello-2", { json: { expiresAt: "2020-01-01T00:00:00Z" } }),
    );
    expect(expired.expired).toBe(true);
    expect((await visit(expired.url)).status).toBe(404);
  });
});

describe("links API", () => {
  test("creates a link that redirects", async () => {
    const res = await call("POST", "/api/links", {
      json: { target: "https://example.com/a/very/long/path?x=1", slug: "ex", title: "Example" },
    });
    expect(res.status).toBe(201);
    const l = await json(res);
    expect(l).toMatchObject({
      slug: "ex",
      target: "https://example.com/a/very/long/path?x=1",
      title: "Example",
      pageTitle: null,
      expired: false,
      url: `${SITE}/ex`,
      apiUrl: `${SITE}/api/links/ex`,
    });
    const hit = await visit(l.url);
    expect(hit.status).toBe(302);
    expect(hit.headers.get("location")).toBe("https://example.com/a/very/long/path?x=1");

    const list = (await (await call("GET", "/api/links")).json()) as Json[];
    expect(list.map((x) => x.slug)).toContain("ex");
    expect(await json(await call("GET", "/api/links/ex"))).toMatchObject({ slug: "ex" });
  });

  test("only accepts http(s) targets and images", async () => {
    for (const target of ["javascript:alert(1)", "ftp://example.com/x", "not a url"]) {
      expect((await call("POST", "/api/links", { json: { target } })).status).toBe(400);
    }
    const img = await call("POST", "/api/links", {
      json: { target: "https://example.com", image: "data:image/png;base64,AAAA" },
    });
    expect(img.status).toBe(400);
    expect((await call("POST", "/api/links", { json: {} })).status).toBe(400);
  });

  test("rejects taken and reserved slugs with 409", async () => {
    for (const slug of ["ex", "admin", "Login", "inbox", "api"]) {
      const res = await call("POST", "/api/links", {
        json: { target: "https://example.com", slug },
      });
      expect(res.status).toBe(409);
    }
  });

  test("patches target, clears fields, and expires", async () => {
    const updated = await json(
      await call("PATCH", "/api/links/ex", {
        json: { target: "https://example.org/", title: null },
      }),
    );
    expect(updated).toMatchObject({ target: "https://example.org/", title: null, slug: "ex" });
    expect((await visit(updated.url)).headers.get("location")).toBe("https://example.org/");

    const expired = await json(
      await call("PATCH", "/api/links/ex", { json: { expiresAt: "2020-01-01T00:00:00Z" } }),
    );
    expect(expired.expired).toBe(true);
    expect((await visit(expired.url)).status).toBe(404);
    expect((await call("PATCH", "/api/links/missing", { json: {} })).status).toBe(404);
  });
});

test("llms.txt documents the new endpoints with the site URL filled in", async () => {
  const text = await (await app.fetch(new Request("http://localhost/llms.txt"))).text();
  for (const path of ["/api/sites", "/api/files", "/api/snippets", "/api/links"]) {
    expect(text).toContain(`${SITE}${path}`);
  }
  expect(text).toContain(`PUT ${SITE}/api/sites/<slug>`);
  expect(text).not.toContain("{{SITE_URL}}");
  expect(text).not.toContain(key);
});

test("admin can immediately expire and restore a scheduled share", async () => {
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  const share = await json(
    await call("POST", "/api/links", { json: { target: "https://example.org", expiresAt } }),
  );
  const toggle = () =>
    app.fetch(
      new Request(`http://localhost/admin/links/${share.id}/expire`, {
        method: "POST",
        headers: { "X-Api-Key": process.env.ADMIN_API_KEY! },
      }),
    );
  expect((await toggle()).status).toBe(302);
  expect((await visit(share.url)).status).toBe(404);
  expect((await toggle()).status).toBe(302);
  expect((await visit(share.url)).status).toBe(302);
});

describe("sites", () => {
  const root = join(dir, "uploads", "sites");
  async function bundle(slug: string, files: Record<string, string>) {
    const { downloadZip } = await import("client-zip");
    const zip = await downloadZip(
      Object.entries(files).map(([name, input]) => ({ name, input })),
    ).blob();
    const form = new FormData();
    form.set("file", zip, "demo.zip");
    form.set("slug", slug);
    return form;
  }

  test("one share per ZIP, nested pages, assets, analytics, and isolated cleanup", async () => {
    const form = await bundle("demo", {
      "dist/index.html": "Home",
      "dist/docs/index.html": "Docs",
      "dist/a b.js": "console.log(1)",
      "__MACOSX/foo": "ignored",
    });
    const response = await call("POST", "/api/sites", { form });
    const site = await json(response);
    expect(site).toMatchObject({
      slug: "demo",
      fileCount: 3,
      url: `${SITE}/sites/demo/`,
      apiUrl: `${SITE}/api/sites/demo`,
    });
    expect(response.status).toBe(201);
    expect((await call("POST", "/api/sites", { form })).status).toBe(409);
    expect((await visit(`${SITE}/sites/demo`)).headers.get("location")).toBe("/sites/demo/");
    const home = await visit(site.url);
    expect(home.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
    expect(await home.text()).toBe("Home");
    expect((await visit(`${site.url}docs`)).headers.get("location")).toBe("/sites/demo/docs/");
    expect(await (await visit(`${site.url}docs/`)).text()).toBe("Docs");
    const js = await visit(`${site.url}a%20b.js`);
    expect(js.headers.get("content-type")).toContain("javascript");
    expect(await js.text()).toBe("console.log(1)");
    expect((await visit(`${site.url}missing`)).status).toBe(404);
    const { schema } = await import("@/db");
    expect(
      db
        .select()
        .from(schema.events)
        .all()
        .filter((e) => e.resourceId === site.id),
    ).toHaveLength(2);
    const next = await json(
      await call("POST", "/api/sites", { form: await bundle("other", { "index.html": "Other" }) }),
    );
    expect((await visit(`${site.url}..%2f${next.id}/index.html`)).status).toBe(404);
    expect((await readdir(root)).length).toBe(2);
    expect(await json(await call("DELETE", "/api/sites/demo"))).toEqual({ deleted: true });
    expect(await readdir(root)).toEqual([String(next.id)]);
    expect((await visit(site.url)).status).toBe(404);
    expect(await (await visit(next.url)).text()).toBe("Other");
    const expiry = new Date(Date.now() + 600000);
    expect(
      (await call("PATCH", "/api/sites/other", { json: { expiresAt: expiry.toISOString() } }))
        .status,
    ).toBe(200);
    const { cleanExpiredSites } = await import("@/lib/sites");
    await cleanExpiredSites(expiry);
    expect(await readdir(root)).toEqual([]);
    expect((await visit(next.url)).status).toBe(404);
  });

  test("republishing replaces the entire build and preserves the share", async () => {
    const path = "/api/sites/revision";
    const initial = await bundle("revision", { "index.html": "First", "old.css": "old" });
    initial.set("expiresAt", new Date(Date.now() + 86400000).toISOString());
    const site = await json(await call("POST", "/api/sites", { form: initial }));
    expect(await (await visit(site.url)).text()).toBe("First");
    const bad = await bundle("revision", { "index.html": "Partial", foo: "a", "foo/bar": "b" });
    expect((await call("PUT", path, { form: bad })).status).toBe(400);
    expect(await (await visit(site.url)).text()).toBe("First");
    expect(await readdir(root)).toEqual([String(site.id)]);
    const form = await bundle("revision", { "index.html": "Second" });
    form.delete("slug");
    const res = await call("PUT", path, { form });
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ ...site, size: 6, fileCount: 1 });
    expect(await (await visit(site.url)).text()).toBe("Second");
    expect((await visit(`${site.url}old.css`)).status).toBe(404);
    const { schema } = await import("@/db");
    expect(
      db
        .select()
        .from(schema.events)
        .all()
        .filter((e) => e.resourceId === site.id),
    ).toHaveLength(3);
    expect(await readdir(root)).toHaveLength(1);
    const builds = await Promise.all(
      ["A", "B"].map((value) => bundle("revision", { "index.html": value })),
    );
    const competing = await Promise.all(builds.map((form) => call("PUT", path, { form })));
    expect(competing.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await readdir(root)).toHaveLength(1);
    expect((await call("DELETE", path)).status).toBe(200);
    expect((await call("PUT", path, { form })).status).toBe(404);
    expect(await readdir(root)).toEqual([]);
  });

  test("admin deploys compressed content with automatic deletion and can delete early", async () => {
    const { ZipWriter, BlobWriter, TextReader } = await import("@zip.js/zip.js");
    const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
    const html = "Hello!".repeat(20000);
    await zip.add("index.html", new TextReader(html));
    const form = new FormData();
    form.set("file", await zip.close(), "compressed.zip");
    form.set("slug", "compressed");
    form.set("lifetime", "7");
    const admin = (path: string, body?: FormData) =>
      app.fetch(
        new Request(`http://localhost/admin${path}`, {
          headers: { "X-Api-Key": process.env.ADMIN_API_KEY! },
          method: body ? "POST" : "GET",
          body,
        }),
      );
    expect((await admin("/sites", form)).status).toBe(302);
    const site = await json(await call("GET", "/api/sites/compressed"));
    expect(site.expiresAt).toBeTruthy();
    expect(await (await visit(site.url)).text()).toBe(html);
    for (const path of ["/sites", ""])
      expect(await (await admin(path)).text()).toContain("/sites/compressed/");
    const action = `/sites/${site.id}/republish`;
    expect(await (await admin("/sites")).text()).toContain(`/admin${action}`);
    expect((await admin(action, await bundle("compressed", { "index.html": "New" }))).status).toBe(
      302,
    );
    expect(await (await visit(site.url)).text()).toBe("New");
    expect((await admin(`/sites/${site.id}/delete`, new FormData())).status).toBe(302);
    expect(await readdir(root)).toEqual([]);
  });

  test("rejects invalid archives and removes partial files", async () => {
    for (const form of [
      upload("fake.zip", "bad", "application/zip"),
      await bundle("bad", { readme: "no index" }),
      await bundle("bad", { "index.html": "a", "../escape": "b" }),
      await bundle("bad", { "index.html": "a", foo: "b", "foo/bar": "c" }),
    ]) {
      expect((await call("POST", "/api/sites", { form })).status).toBe(400);
    }
    expect(await readdir(root)).toEqual([]);
  });
});

describe("plan passwords", () => {
  const html = "<title>Private itinerary</title>secret details";
  const request = (path: string, init: RequestInit = {}) =>
    app.fetch(new Request(`http://localhost${path}`, init));
  const unlock = (path: string, password: string) =>
    request(path, { method: "POST", body: new URLSearchParams({ password }) });

  test("gates the whole document, preserves protection on PUT and revokes old access", async () => {
    const created = await call("POST", "/api/plans", { json: { html, generatePassword: true } });
    expect(created.status).toBe(201);
    const plan = await json(created);
    expect(plan.passwordProtected).toBe(true);
    expect(plan.generatedPassword).toBeString();
    const path = `/p/${plan.slug}.html`;
    const api = `/api/plans/${plan.slug}.html`;
    for (const response of [await request(path), await unlock(path, "wrong")]) {
      expect(response.status).toBe(401);
      const body = await response.text();
      expect(body).toContain("Plan password");
      expect(body).not.toContain("Private itinerary");
      expect(body).not.toContain("secret details");
      expect(body).not.toContain(String(plan.generatedPassword));
    }
    const granted = await unlock(path, String(plan.generatedPassword));
    expect(granted.status).toBe(303);
    const cookie = granted.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain(`Path=${path}`);
    const read = () => request(path, { headers: { cookie: cookie.split(";")[0] ?? "" } });
    const original = await read();
    expect(original.headers.get("cache-control")).toContain("no-store");
    expect(original.headers.get("content-security-policy")).toContain("sandbox");
    expect(await original.text()).toBe(html);
    expect(
      (await request(api, { method: "PUT", body: "revision", headers: { "X-Share-Key": key } }))
        .status,
    ).toBe(200);
    expect((await request(path)).status).toBe(401);
    expect(await (await read()).text()).toBe("revision");
    const patch = (data: unknown) => call("PATCH", api, { json: data });
    for (const bad of [{ password: "  " }, { password: "x", generatePassword: true }, {}]) {
      expect((await patch(bad)).status).toBe(400);
    }
    const changed = await json(await patch({ password: "replacement" }));
    expect(changed.passwordProtected).toBe(true);
    expect(JSON.stringify(changed)).not.toContain("replacement");
    expect((await read()).status).toBe(401);
    expect((await unlock(path, String(plan.generatedPassword))).status).toBe(401);
    expect((await unlock(path, "replacement")).status).toBe(303);
    const reset = await json(await patch({ generatePassword: true }));
    expect(reset.generatedPassword).toBeString();
    expect((await unlock(path, String(reset.generatedPassword))).status).toBe(303);
    expect((await json(await patch({ password: null }))).passwordProtected).toBe(false);
    expect(await (await request(path)).text()).toBe("revision");
  });

  test("admin can protect an existing public plan and remove its password", async () => {
    const plan = await json(
      await request("/api/plans", { method: "POST", headers: { "X-Share-Key": key }, body: html }),
    );
    expect(await (await visit(plan.url)).text()).toBe(html);
    const headers = { "X-Api-Key": "temporary-admin-test-key" };
    const list = async () => (await request(`/admin/plans?q=${plan.slug}`, { headers })).text();
    const page = await list();
    const action = page.match(/action="(\/admin\/plans\/[^/"]+\/password)"/)?.[1];
    if (!action) throw new Error("missing password control");
    const save = (fields: Record<string, string>) =>
      request(action, { method: "POST", headers, body: new URLSearchParams(fields) });
    expect((await save({ password: "admin-chosen" })).status).toBe(303);
    expect((await visit(plan.url)).status).toBe(401);
    expect(await list()).toContain("Change password");
    expect(await list()).not.toContain("argon2id");
    expect((await save({ remove: "yes" })).status).toBe(303);
    expect(await (await visit(plan.url)).text()).toBe(html);
  });
});
