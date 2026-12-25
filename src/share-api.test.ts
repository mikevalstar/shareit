import { afterAll, beforeAll, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* Runs the real app against a throwaway database and upload dir. Env must be set before the
   app (and its db module) is imported, hence the dynamic imports. */
const dir = await mkdtemp(join(tmpdir(), "shareit-test-"));
process.env.DB_PATH = join(dir, "test.db");
process.env.VIDEO_TEMP_DIR = join(dir, "video-tmp");
process.env.UPLOAD_DIR = join(dir, "uploads");
process.env.INBOX_DIR = join(dir, "inbox");
process.env.ADMIN_API_KEY = "temporary-admin-test-key";
process.env.LINK_SCREENSHOTS = "off";
process.env.NODE_ENV = "test";
delete process.env.AUTO_TAGS;
process.env.FILE_MAX_BYTES = "1024";
process.env.PUBLIC_URL = "https://share.test";

process.env.STORAGE_BACKEND = "disk";
delete process.env.TURSO_DB_URL;
delete process.env.TURSO_DB_TOKEN;
const { db } = await import("@/db");
const { migrate } = await import("drizzle-orm/libsql/migrator");
await migrate(db, { migrationsFolder: join(import.meta.dir, "../drizzle") });
await import("./plan-data-cases");
const { getOrCreateShareKey } = await import("@/lib/share-key");
const app = (await import("@/index")).default;

const SITE = "https://share.test";
let key = "";

beforeAll(async () => {
  key = await getOrCreateShareKey();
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

const request = (path: string, init: RequestInit = {}) =>
  app.fetch(new Request(`http://localhost${path}`, init));

test("automatic matching uses only whole existing topics", async () => {
  const { matchTopics } = await import("@/lib/tags");
  const allowed = new Set(["coffee", "night-photography", "go", "art"]);
  expect(
    matchTopics(
      allowed,
      ["coffee-notes", "Night Photography", "unknown"],
      "Go to the coffee party.pdf",
    ),
  ).toEqual(["night-photography", "coffee"]);
  expect(matchTopics(allowed, ["invented"], "image.png")).toEqual([]);
});

test("new libraries start with 100 distinct tags", async () => {
  const tags = (await (await call("GET", "/api/tags")).json()) as { name: string }[];
  expect(new Set(tags.map((t) => t.name)).size).toBe(100);
  expect(tags.map((t) => t.name)).toContain("night-photography");
  const { groups, library } = await import("@/lib/tags");
  const items = await library();
  expect((await groups()).map((g) => items.filter((t) => t.groupId === g.id).length)).toEqual(
    Array(10).fill(10),
  );
});

test("admin Ollama status reports configured models and tolerates outages", async () => {
  const path = "/admin/settings/ollama";
  expect((await request(path)).headers.get("location")).toBe("/login");
  const headers = { "X-Api-Key": "temporary-admin-test-key" };
  const original = { ...process.env };
  let unavailable = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (unavailable) return new Response(null, { status: 503 });
      switch (new URL(req.url).pathname) {
        case "/api/version":
          return Response.json({ version: "1.2.3" });
        case "/api/tags":
          return Response.json({ models: [{ name: "draft:latest" }, { name: "extra:2b" }] });
        case "/api/ps":
          return Response.json({ models: [{ name: "draft:latest" }] });
        default:
          return new Response(null, { status: 404 });
      }
    },
  });
  try {
    process.env.OLLAMA_URL = server.url.origin + "/?token=private-value";
    process.env.OLLAMA_LINK_MODEL = "draft";
    process.env.OLLAMA_IMAGE_MODEL = "vision";
    const html = await (await request(path, { headers })).text();
    for (const label of ["Connected", "1.2.3", "Loaded", "Installed", "Missing", "vision"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("private-value");
    expect(html).not.toContain(key);
    unavailable = true;
    const offline = await (await request(path, { headers })).text();
    expect(offline).toContain("Unavailable");
    expect(offline).not.toContain("Missing");
  } finally {
    server.stop(true);
    for (const name of ["OLLAMA_URL", "OLLAMA_LINK_MODEL", "OLLAMA_IMAGE_MODEL"]) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  }
});

test("Safari can load the paper plane from public pages and the default touch icon URL", async () => {
  const fallback = await request("/apple-touch-icon.png");
  expect(fallback.headers.get("content-type")).toBe("image/png");
  const png = await fallback.bytes();
  for (const page of ["/", "/login"]) {
    const html = await (await request(page)).text();
    expect(html).toContain('rel="manifest" href="/static/shareit.webmanifest"');
    const href = html.match(/rel="apple-touch-icon" href="([^"]+)"/)?.[1];
    expect(href).toBeDefined();
    if (href) expect(await (await request(href)).bytes()).toEqual(png);
  }
});

describe("share key", () => {
  test("Settings requires authentication and keeps the key off Plans", async () => {
    const headers = { "X-Api-Key": "temporary-admin-test-key" };
    expect((await request("/admin/settings")).headers.get("location")).toBe("/login");
    const settings = await request("/admin/settings", { headers });
    expect(settings.headers.get("cache-control")).toContain("no-store");
    const page = await settings.text();
    expect(page).toContain(key);
    expect(page).toContain(`${SITE}/skills/shareit/SKILL.md`);
    const choices = page.split('name="skill-tool"').slice(1);
    expect(choices).toHaveLength(5);
    for (const [tool, directory] of [
      ["Codex", ".agents"],
      ["Claude Code", ".claude"],
      ["Grok Build", ".agents"],
      ["Antigravity", ".gemini/config"],
      ["GitHub Copilot", ".copilot"],
    ]) {
      const choice = choices.find((item) => item.includes(`Copy install command for ${tool}`));
      expect(choice?.split(`$HOME/${directory}/skills/shareit/SKILL.md`)).toHaveLength(3);
    }
    const plans = await (await request("/admin/plans", { headers })).text();
    expect(plans).toContain('href="/admin/settings"');
    expect(plans).not.toContain(key);
  });

  const endpoints: [string, string][] = [
    ["GET", "/api/plans"],
    ["GET", "/api/plans/Ab3def4Gh5jk.html"],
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

describe("admin snippet suggestions", () => {
  const suggest = (files: unknown[], key = process.env.ADMIN_API_KEY!) =>
    app.fetch(
      new Request("http://localhost/admin/api/snippet-suggestions", {
        method: "POST",
        headers: { "X-API-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ files }),
      }),
    );

  test("requires admin access and nonempty code", async () => {
    expect((await suggest([], "invalid")).status).toBe(401);
    expect((await suggest([])).status).toBe(400);
    expect((await suggest([{ filename: "", language: "", content: " " }])).status).toBe(400);
  });

  test("limits multi-file excerpts, avoids slug collisions and rejects invalid drafts", async () => {
    const original = process.env.OLLAMA_URL;
    const files = [
      { filename: "echo.ts", language: "ts", content: "x".repeat(1_000_000) },
      { filename: "test.ts", language: "ts", content: "echo(1)" },
    ];
    const draft = { title: "Echo", description: "Echoes its input.", slug: "Echo Example!" };
    let response = JSON.stringify(draft);
    let prompt = "";
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        prompt = ((await req.json()) as { prompt: string }).prompt;
        return Response.json({ response });
      },
    });
    try {
      process.env.OLLAMA_URL = server.url.origin;
      expect(
        (await call("POST", "/api/snippets", { json: { files, slug: "echo-example" } })).status,
      ).toBe(201);
      expect(await json(await suggest(files))).toEqual({ ...draft, slug: "echo-example-2" });
      expect(JSON.parse(prompt)).toEqual([{ ...files[0], content: "x".repeat(3072) }, files[1]]);
      expect((await suggest([files[0]])).status).toBe(200);
      expect(JSON.parse(prompt)).toEqual([{ ...files[0], content: "x".repeat(6144) }]);
      const large = { filename: "界".repeat(200), language: "ts", content: "\\🎨".repeat(3000) };
      expect((await suggest(Array(50).fill(large))).status).toBe(200);
      expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(7168);
      expect(JSON.parse(prompt)[0].content).toStartWith("\\🎨");
      response = "{}";
      expect((await suggest(files)).status).toBe(502);
    } finally {
      server.stop(true);
      if (original === undefined) delete process.env.OLLAMA_URL;
      else process.env.OLLAMA_URL = original;
    }
  });
});

describe("admin link suggestions", () => {
  const suggest = (target: string, key = process.env.ADMIN_API_KEY!) =>
    app.fetch(
      new Request("http://localhost/admin/api/link-suggestions", {
        method: "POST",
        headers: { "X-API-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ target, pageTitle: "Guide", description: "Getting started" }),
      }),
    );

  test("requires admin access and an HTTP URL", async () => {
    expect((await suggest("https://example.org", "invalid")).status).toBe(401);
    expect((await suggest("file:///etc/hosts")).status).toBe(400);
  });

  test("suggests editable fields, omits URL secrets and rejects malformed output", async () => {
    const original = process.env.OLLAMA_URL;
    const draft = { title: "Getting started", description: "A quick introduction." };
    let prompt = "";
    let response = JSON.stringify(draft);
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        prompt = ((await req.json()) as { prompt: string }).prompt;
        return Response.json({ response });
      },
    });
    try {
      process.env.OLLAMA_URL = server.url.origin;
      const res = await suggest("https://me:secret@example.org/guide?key=private#hidden");
      expect(await json(res)).toEqual(draft);
      expect(JSON.parse(prompt)).toEqual({
        target: "example.org/guide",
        pageTitle: "Guide",
        description: "Getting started",
      });
      for (response of [
        "bad JSON",
        '{"title":"missing description"}',
        JSON.stringify({ ...draft, title: "x".repeat(201) }),
      ]) {
        expect((await suggest("https://example.org")).status).toBe(502);
      }
    } finally {
      server.stop(true);
      if (original === undefined) delete process.env.OLLAMA_URL;
      else process.env.OLLAMA_URL = original;
    }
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

test("the public skill downloads without credentials and points to the live guide", async () => {
  const res = await call("GET", "/skills/shareit/SKILL.md", { key: null });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-disposition")).toContain("attachment");
  const text = await res.text();
  expect(text).toStartWith("---\nname: shareit");
  expect(text).toContain(`${SITE}/llms.txt`);
  expect(text).not.toContain(key);
  expect(text).not.toContain("{{SITE_URL}}");
});

test("discover private plan metadata and retrieve the exact editable source", async () => {
  const html = "<title>Discovery 100% ✨</title>\r\n<body>original</body>";
  const plan = await json(
    await call("POST", "/api/plans", {
      json: { html, dynamic: true, generatePassword: true, tags: [" Project ", "project"] },
    }),
  );
  const path = `/api/plans/${plan.slug}.html`;
  const res = await call(
    "GET",
    "/api/plans?q=discovery%20100%25&tag=PROJECT&from=2000-01-01&to=2099-12-31",
  );
  expect(res.headers.get("cache-control")).toBe("no-store");
  const list = await json(res);
  expect(list).toMatchObject({
    total: 1,
    page: 1,
    pageSize: 50,
    plans: [
      {
        slug: plan.slug,
        tags: ["project"],
        dynamic: true,
        passwordProtected: true,
        updateUrl: SITE + path,
      },
    ],
  });
  for (const field of ["passwordHash", "storagePath", "dataSecret", "generatedPassword"])
    expect(JSON.stringify(list)).not.toContain(field);
  for (const filter of ["page=2", "to=2000-01-01", "from=2099-12-31", "tag=proj"]) {
    expect((await json(await call("GET", `/api/plans?q=${plan.slug}&${filter}`))).plans).toEqual(
      [],
    );
  }
  for (const filter of ["from=2026-02-30", "from=2026-02-01&to=2026-01-01", "page=0"]) {
    expect((await call("GET", `/api/plans?${filter}`)).status).toBe(400);
  }
  const source = await call("GET", path);
  expect(source.headers.get("content-disposition")).toContain("attachment");
  expect(source.headers.get("cache-control")).toBe("no-store");
  expect(await source.text()).toBe(html);
  expect((await call("GET", "/api/plans/invalid")).status).toBe(400);
  expect((await call("GET", "/api/plans/222222222222.html")).status).toBe(404);
  expect((await call("PATCH", path, { json: { tags: [" "] } })).status).toBe(400);
  expect((await call("PATCH", path, { json: { tags: ["new-tag"] } })).status).toBe(200);
  const put = await app.fetch(
    new Request(SITE + path, {
      method: "PUT",
      headers: { "X-Share-Key": key },
      body: "replacement",
    }),
  );
  expect(put.status).toBe(200);
  expect((await json(await call("GET", `/api/plans?q=${plan.slug}&tag=new-tag`))).total).toBe(1);
  expect(await (await call("GET", path)).text()).toBe("replacement");
});

test("public guide index links to focused, credential-free guides", async () => {
  const read = async (path: string) => {
    const res = await call("GET", path, { key: null });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).not.toContain("{{SITE_URL}}");
    expect(text).not.toContain(key);
    return text;
  };
  const index = await read("/llms.txt");
  expect(index).toContain("X-Share-Key");
  expect(index).not.toContain("curl ");
  const topics = ["plans", "polls", "albums", "files", "sites", "snippets", "links"];
  for (const topic of [...topics, "inbox", "search", "tags"]) {
    const path = `/llms/${topic}.txt`;
    expect(index).toContain(SITE + path);
    const guide = await read(path);
    expect(guide).toContain(SITE + "/llms.txt");
    expect(guide.split("```").length % 2).toBe(1);
    if (topic === "search") {
      for (const kind of topics) expect(guide).toContain(`/api/${kind}`);
    } else if (topic === "inbox") {
      expect(guide).toContain(SITE + "/inbox");
    } else {
      expect(guide).toContain(`${SITE}/api/${topic}`);
    }
    if (topic === "sites") expect(guide).toContain(`PUT ${SITE}/api/sites/<slug>`);
  }
  expect((await call("GET", "/llms/unknown.txt", { key: null })).status).toBe(404);
});

test("poll edits reject unknown and repeated IDs without losing votes", async () => {
  const slug = "poll-edit";
  const path = `/api/polls/${slug}`;
  const created = await call("POST", "/api/polls", {
    json: { title: "Where?", slug, options: ["Lake", "Beach"] },
  });
  expect(created.status).toBe(201);
  const { id, options } = (await created.json()) as {
    id: string;
    options: { id: string; content: string }[];
  };
  const first = options[0]!;
  const vote = await request(`/poll/${slug}`, {
    method: "POST",
    body: new URLSearchParams({ name: "Taylor", option: first.id }),
  });
  expect(vote.status).toBe(303);
  const before = await json(await call("GET", path));
  expect(before.voterCount).toBe(1);
  for (const invalid of [
    [{ ...first, id: "opt1…" }, "Park"],
    [first, first],
  ]) {
    const res = await call("PATCH", path, { json: { title: "Changed", options: invalid } });
    expect(res.status).toBe(400);
    expect((await json(res)).error).toContain("option ID");
  }
  const form = new URLSearchParams({
    title: "Changed",
    "options[0][id]": first.id,
    "options[0][content]": "Lake",
    "options[1][id]": first.id,
    "options[1][content]": "Beach",
  });
  const admin = await request(`/admin/polls/${id}`, {
    method: "POST",
    headers: { "X-Api-Key": "temporary-admin-test-key" },
    body: form,
  });
  expect(admin.status).toBe(400);
  expect(await json(await call("GET", path))).toEqual(before);
  const revised = await call("PATCH", path, {
    json: { options: ["Park", { ...first, content: "The lake" }] },
  });
  expect(revised.status).toBe(200);
  expect(await json(revised)).toMatchObject({
    voterCount: 1,
    options: [
      { content: "Park", votes: 0 },
      { id: first.id, content: "The lake", votes: 1 },
    ],
  });
});

test("poll and album content keeps formatting but cannot run script", async () => {
  const attack = `**Bold** [site](https://example.com) <img src="x" onerror="alert(1)">
<script>alert(2)</script><a href="javascript:alert(3)">bad</a><i class="fixed" style="color:red">i</i>`;
  const poll = await json(
    await call("POST", "/api/polls", {
      json: { title: "Safe", description: attack, options: [attack, "Other"] },
    }),
  );
  const album = await json(
    await call("POST", "/api/albums", { json: { title: "Safe", description: attack } }),
  );
  const results = await app.fetch(
    new Request(`http://localhost/admin/polls/${poll.id}/results`, {
      headers: { "X-API-Key": process.env.ADMIN_API_KEY! },
    }),
  );
  expect(results.status).toBe(200);
  for (const res of [await visit(poll.url), await visit(album.url), results]) {
    const html = await res.text();
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">site</a>',
    );
    expect(html).toContain("<i>i</i>");
    expect(html).not.toMatch(/onerror|alert\(|javascript:/);
  }
});

test("sign-in attempts are limited per IP and reset after success", async () => {
  const previous = process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_PASSWORD_HASH = await (await import("argon2")).default.hash("right");
  const login = async (address: string, password: string) => {
    const req = new Request("http://localhost/login", {
      method: "POST",
      // Untrusted forwarding headers must not buy extra attempts.
      headers: { "X-Forwarded-For": crypto.randomUUID(), "X-Real-IP": "203.0.113.9" },
      body: new URLSearchParams({ password }),
    });
    return (await app.fetch(req, { requestIP: () => ({ address }) })).status;
  };
  const wrong = (address: string, count: number) =>
    Promise.all(Array.from({ length: count }, () => login(address, "wrong")));
  try {
    expect((await wrong("192.0.2.1", 12)).filter((status) => status === 429)).toHaveLength(2);
    expect(await login("192.0.2.1", "right")).toBe(429);
    expect(await login("192.0.2.2", "right")).toBe(302);
    await wrong("192.0.2.3", 9);
    expect(await login("192.0.2.3", "right")).toBe(302);
    expect(await login("192.0.2.3", "wrong")).toBe(401);
    // Addresses in one IPv6 /64 share a budget.
    await wrong("2001:db8:1:1::1", 10);
    expect(await login("2001:db8:1:1::2", "right")).toBe(429);
    expect(await login("2001:db8:1:2::1", "right")).toBe(302);
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = previous;
  }
});

test("the shared inbox limit and notifications count only accepted files", async () => {
  const send = async (content: string, i: number) => {
    const form = upload("note.txt", content, "text/plain");
    const headers = { "X-Forwarded-For": `192.0.2.${i}` };
    const req = new Request("http://localhost/inbox", { method: "POST", headers, body: form });
    const response = await app.fetch(req);
    // Let the background notification finish its local DB reads and mocked fetch.
    await Bun.sleep(0);
    return response.headers.get("location");
  };
  const endpoint = "https://web.push.apple.com/test-device";
  const path = "/admin/inbox/push";
  const subscribe = (endpoint: string, enabled = true) =>
    request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": process.env.ADMIN_API_KEY! },
      body: JSON.stringify({ endpoint, enabled }),
    });
  expect((await request(path, { method: "POST" })).status).toBe(302);
  expect((await subscribe("https://example.org/")).status).toBe(400);
  const push = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 410 }));
  try {
    expect((await subscribe(endpoint)).status).toBe(204);
    expect((await subscribe(endpoint)).status).toBe(204);
    expect(await send("", 0)).toBe("/inbox?err=empty");
    expect(push).not.toHaveBeenCalled();
    expect(await send("private", 1)).toBe("/inbox?ok=1");
    expect(push).toHaveBeenCalledTimes(1);
    const [target, init] = push.mock.calls[0]!;
    expect(target).toBe(endpoint);
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get("Authorization")).toStartWith("vapid t=");
    // A gone endpoint is removed. Explicitly disabled devices stay silent too.
    expect(await send("next", 2)).toBe("/inbox?ok=1");
    expect(push).toHaveBeenCalledTimes(1);
    expect((await subscribe(endpoint)).status).toBe(204);
    expect((await subscribe(endpoint, false)).status).toBe(204);
    expect(await send("next", 3)).toBe("/inbox?ok=1");
    expect(push).toHaveBeenCalledTimes(1);
    push.mockResolvedValue(new Response(null, { status: 201 }));
    await subscribe(endpoint);
    const sent = await Promise.all(Array.from({ length: 28 }, (_, i) => send("hi", i + 4)));
    expect(sent.filter((location) => location === "/inbox?ok=1")).toHaveLength(27);
    expect(sent.filter((location) => location === "/inbox?err=rate")).toHaveLength(1);
    expect(push).toHaveBeenCalledTimes(28);
  } finally {
    await subscribe(endpoint, false);
    push.mockRestore();
  }
});

test("a write waits for another process to release the database", async () => {
  const script = `import { Database } from "bun:sqlite";
    const db = new Database(process.env.DB_PATH);
    db.exec("begin immediate");
    console.log("locked");
    await Bun.sleep(200);
    db.exec("commit");`;
  const other = Bun.spawn(["bun", "-e", script], { env: process.env, stdout: "pipe" });
  await other.stdout.getReader().read();
  const res = await call("POST", "/api/links", { json: { target: "https://example.com/lock" } });
  expect(res.status).toBe(201);
  expect(await other.exited).toBe(0);
});

test("album expiry stops public reads at the boundary and limits image caching", async () => {
  const sharp = (await import("sharp")).default;
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const form = new FormData();
  form.set("file", new File([png], "blue.png", { type: "image/png" }));
  const path = "/api/albums/blue";
  const album = await json(
    await call("POST", "/api/albums", { json: { title: "Blue", slug: "blue" } }),
  );
  const photo = await json(await call("POST", path + "/photos", { form }));
  const thumb = `${photo.url}/thumb.webp`;
  const display = `${photo.url}/display.jpg`;
  expect((await visit(thumb)).headers.get("cache-control")).toBe("public, max-age=604800");
  const now = Math.floor(Date.now() / 1000) * 1000;
  const expiry = new Date(now + 60_000);
  try {
    setSystemTime(now);
    expect((await call("PATCH", path, { json: { expiresAt: expiry } })).status).toBe(200);
    for (const url of [thumb, display, photo.originalUrl]) {
      expect((await visit(url)).headers.get("cache-control")).toContain(
        "max-age=60, must-revalidate",
      );
    }
    setSystemTime(expiry);
    for (const url of [
      album.url,
      photo.url,
      thumb,
      display,
      photo.originalUrl,
      `${album.url}/download.zip`,
    ]) {
      expect((await visit(url)).status).toBe(404);
    }
    const owner = await request(new URL(thumb).pathname, {
      headers: { "X-Api-Key": "temporary-admin-test-key" },
    });
    expect(owner.status).toBe(200);
    expect(owner.headers.get("cache-control")).toBe("private, no-store");
    expect((await call("PATCH", path, { json: { expiresAt: null } })).status).toBe(200);
    expect((await visit(album.url)).status).toBe(200);
  } finally {
    setSystemTime();
  }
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
      (await db.select().from(schema.events).all()).filter((e) => e.resourceId === site.id),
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
      (await db.select().from(schema.events).all()).filter((e) => e.resourceId === site.id),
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

describe("dynamic plans", () => {
  const html = "<!doctype html><html><head><title>Board</title></head><body>hi</body></html>";
  const request = (path: string, init: RequestInit = {}) =>
    app.fetch(new Request(`http://localhost${path}`, init));
  const rpc = (
    slug: unknown,
    body: unknown,
    init: { query?: string; key?: boolean; token?: string } = { key: true },
  ) =>
    request(`/p/${slug}/api${init.query ?? ""}`, {
      method: "POST",
      headers: {
        Origin: "null",
        "Content-Type": "text/plain",
        ...(init.key ? { "X-Share-Key": key } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  const create = async (extra: Record<string, unknown> = {}) =>
    json(await call("POST", "/api/plans", { json: { html, dynamic: true, ...extra } }));
  const runtimeOf = (page: string) => page.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

  test("injects the runtime first in <head> and serves a CORS data API", async () => {
    const plan = await create();
    expect(plan.dynamic).toBe(true);
    expect(plan.dataUrl).toBe(`${SITE}/p/${plan.slug}/api`);
    const page = await visit(plan.url);
    expect(page.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect(page.headers.get("content-security-policy")).toContain(
      `connect-src ${plan.dataUrl} ${plan.dataUrl}/events;`,
    );
    expect(page.headers.get("content-security-policy")).not.toContain("unsafe-eval");
    const body = await page.text();
    expect(body.startsWith("<!doctype html><html><head><script>")).toBe(true);
    expect(body).toContain(`"api":"${SITE}/p/${plan.slug}/api"`);
    expect(body).toEndWith("<title>Board</title></head><body>hi</body></html>");

    const plain = await json(await call("POST", "/api/plans", { json: { html } }));
    expect(plain.dynamic).toBe(false);
    expect(await (await visit(plain.url)).text()).toBe(html);
    expect((await rpc(plain.slug, { op: "get", path: "a/b" })).status).toBe(401);

    const preflight = await request(`/p/${plan.slug}/api`, {
      method: "OPTIONS",
      headers: { Origin: "null", "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe("null");
    const external = await request(`/p/${plan.slug}/api`, {
      method: "OPTIONS",
      headers: { Origin: "https://unrelated.test" },
    });
    expect(external.headers.has("access-control-allow-origin")).toBe(false);
    const get = { op: "get", path: "todos/a" };
    const denied = await rpc(plan.slug, get, {});
    expect(denied.status).toBe(401);
    expect(await denied.text()).toBe(await (await rpc("222222222222", get, {})).text());
    const missing = await rpc(plan.slug, get, { token: body.match(/"token":"([^"]+)"/)?.[1] });
    expect(missing.headers.get("access-control-allow-origin")).toBe("null");
    expect(await json(missing)).toEqual({ exists: false });
  });

  test("set, update, delete and query documents like claude.use('db')", async () => {
    const { slug } = await create();
    const ok = async (body: unknown) => {
      const res = await rpc(slug, body);
      expect(res.status).toBe(200);
      return json(res);
    };
    await ok({
      op: "set",
      path: "todos/a",
      data: { text: "milk", n: 3, tags: ["x"], meta: { a: 1 } },
    });
    await ok({ op: "set", path: "todos/b", data: { text: "eggs", n: 1 } });
    await ok({ op: "set", path: "todos/c", data: { text: "jam" } });
    await ok({ op: "set", path: "todos/a/notes/n1", data: { text: "nested" } });
    await ok({ op: "update", path: "todos/a", data: { meta: { b: 2 }, tags: ["y"] } });
    expect(await ok({ op: "get", path: "todos/a" })).toEqual({
      exists: true,
      data: { text: "milk", n: 3, tags: ["y"], meta: { a: 1, b: 2 } },
    });

    const ids = async (q: Record<string, unknown>) =>
      ((await ok({ op: "query", path: "todos", ...q })).docs as { id: string }[]).map((d) => d.id);
    expect(await ids({})).toEqual(["a", "b", "c"]);
    expect(await ids({ orderBy: ["n", "desc"] })).toEqual(["a", "b", "c"]);
    expect(await ids({ orderBy: ["n", "asc"], limit: 2 })).toEqual(["b", "a"]);
    expect(await ids({ where: [["n", ">=", 2]] })).toEqual(["a"]);
    expect(await ids({ where: [["n", "!=", 3]] })).toEqual(["b"]);
    expect(await ids({ where: [["text", "in", ["jam", "eggs"]]] })).toEqual(["b", "c"]);
    expect(await ids({ where: [["tags", "array-contains", "y"]] })).toEqual(["a"]);
    expect(await ids({ where: [["text", "not-in", ["milk"]]] })).toEqual(["b", "c"]);

    await ok({ op: "delete", path: "todos/a" });
    await ok({ op: "delete", path: "todos/a" });
    expect(await ids({})).toEqual(["b", "c"]);
    expect((await ok({ op: "query", path: "todos/a/notes" })).docs).toHaveLength(1);

    const fails = async (body: unknown, status: number, code: string) => {
      const res = await rpc(slug, body);
      expect(res.status).toBe(status);
      expect(((await json(res)).error as unknown as { code: string }).code).toBe(code);
    };
    await fails({ op: "update", path: "todos/zzz", data: { a: 1 } }, 400, "invalid_argument");
    await fails({ op: "get", path: "todos" }, 400, "invalid_argument");
    await fails({ op: "query", path: "todos/b" }, 400, "invalid_argument");
    await fails({ op: "set", path: "todos/../x", data: {} }, 400, "invalid_argument");
    await fails({ op: "set", path: "todos/x", data: [1] }, 400, "invalid_argument");
    await fails(
      { op: "set", path: "big/x", data: { s: "x".repeat(110_000) } },
      400,
      "invalid_argument",
    );
    await fails({ op: "query", path: "todos", where: [["n", "in", 3]] }, 400, "invalid_argument");

    const lease = { op: "acquire", path: "locks/turn", holder: "tab-1", data: { by: "tab-1" } };
    expect((await ok(lease)).acquired).toBe(true);
    expect((await ok({ ...lease, holder: "tab-2" })).acquired).toBe(false);
    expect((await ok({ op: "get", path: "locks/turn" })).data).toEqual({ by: "tab-1" });
  });

  test("password plans need the inlined token or the share key", async () => {
    const plan = await create({ password: "open sesame" });
    const doc = { op: "set", path: "votes/me", data: { pick: 1 } };
    expect((await rpc(plan.slug, doc, {})).status).toBe(401);
    expect((await rpc(plan.slug, doc, { query: "?t=1.forged" })).status).toBe(401);
    expect((await rpc(plan.slug, doc, { key: true })).status).toBe(200);

    const path = `/p/${plan.slug}.html`;
    const granted = await request(path, {
      method: "POST",
      body: new URLSearchParams({ password: "open sesame" }),
    });
    const cookie = (granted.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const page = await (await request(path, { headers: { cookie } })).text();
    const token = page.match(/"token":"([^"]+)"/)?.[1];
    expect(token).toBeString();
    expect((await rpc(plan.slug, doc, { query: `?t=${token}` })).status).toBe(401);
    const read = await rpc(plan.slug, { op: "get", path: "votes/me" }, { token });
    expect(await json(read)).toEqual({ exists: true, data: { pick: 1 } });
  });

  test("expires grants and releases stream slots on cancellation", async () => {
    const { planDataToken, dataTokenExpiry } = await import("@/lib/plan-password");
    const { planStream } = await import("@/lib/plan-stream");
    const grant = { slug: "example", dataSecret: "test-only" };
    const expired = planDataToken(grant, Date.now() - 1);
    expect(dataTokenExpiry(grant, `Bearer ${expired}`)).toBe(0);
    const signal = new AbortController().signal;
    const streams = Array.from({ length: 64 }, () =>
      planStream("example", Date.now() + 60000, signal),
    );
    expect(planStream("example", Date.now() + 60000, signal)).toBeNull();
    await Promise.all(streams.map((stream) => stream?.cancel()));
    const stream = planStream("example", Date.now() + 25, signal);
    expect(stream).toBeTruthy();
    const reader = stream!.getReader();
    expect((await reader.read()).done).toBe(false);
    expect((await reader.read()).done).toBe(true);
  });

  test("streams changed paths to listeners", async () => {
    const { slug } = await create();
    const controller = new AbortController();
    const res = await request(`/p/${slug}/api/events`, {
      headers: { "X-Share-Key": key },
      signal: controller.signal,
    });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    await reader.read(); // the opening ping
    await rpc(slug, { op: "set", path: "cards/c1", data: { x: 1 } });
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain("event: change\ndata: cards/c1");
    controller.abort();
  });

  test("the injected runtime behaves like claude.use('db')", async () => {
    const plan = await create();
    const source = runtimeOf(await (await visit(plan.url)).text());
    const window: Record<string, unknown> = {};
    const opened = Promise.withResolvers<Response>();
    const stream = new TransformStream<Uint8Array, Uint8Array>();
    const writer = stream.writable.getWriter();
    const requests: Request[] = [];
    let denial = 0;
    const fetch = (url: string, init: RequestInit) => {
      const req = new Request(url.replace(SITE, "http://localhost"), init);
      requests.push(req);
      if (denial) return Response.json({ error: { code: "unavailable" } }, { status: denial });
      if (url.endsWith("/events")) return opened.promise;
      return app.fetch(req);
    };
    let reconcile: () => void = () => {
      throw new Error("Expected a periodic reconciliation");
    };
    new Function("window", "fetch", "setInterval", "clearInterval", source)(
      window,
      fetch,
      (fn: () => void) => {
        reconcile = fn;
        return 1;
      },
      () => {},
    );
    const claude = window.claude as { use(name: string): Promise<any> };
    expect(await claude.use("user")).toBeNull();
    const db = await claude.use("db");
    expect(() => db.doc("todos")).toThrow(TypeError);
    expect(() => db.collection("todos/a")).toThrow(TypeError);

    const todos = db.collection("todos");
    const absent = Promise.withResolvers<any>();
    const stopMissing = db.doc("todos/none").onSnapshot(absent.resolve);
    expect((await absent.promise).exists).toBe(false);
    let next = Promise.withResolvers<any>();
    const stop = todos.orderBy("n").onSnapshot((snap: any) => next.resolve(snap));
    expect((await next.promise).empty).toBe(true);
    stopMissing();

    // Both writes precede the first stream connection. Opening it must reconcile this gap.
    const ref = await todos.add({ text: "milk", n: 2 });
    await todos.doc("first").set({ text: "eggs", n: 1 });
    next = Promise.withResolvers<any>();
    opened.resolve(
      new Response(stream.readable, { headers: { "Content-Type": "text/event-stream" } }),
    );
    const last = await next.promise;
    expect(last.docs.map((d: any) => d.data().text)).toEqual(["eggs", "milk"]);

    await ref.update({ done: true });
    next = Promise.withResolvers<any>();
    for (const chunk of [": ping\n\nevent: chan", `ge\ndata: ${ref.path}\n\n`]) {
      await writer.write(new TextEncoder().encode(chunk));
    }
    const changed = await next.promise;
    expect(changed.docChanges().map((c: any) => [c.type, c.doc.id])).toEqual([
      ["modified", ref.id],
    ]);
    expect(changed.docs[0]).toBe(last.docs[0]); // unchanged documents keep their snapshot
    expect(Object.isFrozen(changed.docs[1].data())).toBe(true);
    // A missed event on an otherwise open connection is repaired on the next poll.
    await todos.doc("first").delete();
    next = Promise.withResolvers<any>();
    reconcile();
    expect((await next.promise).docs.map((d: any) => d.id)).toEqual([ref.id]);
    stop();
    await writer.close();
    const streams = requests.filter((req) => req.method === "GET");
    expect(streams).toHaveLength(1);
    expect(streams[0]?.signal.aborted).toBe(true);
    const token = source.match(/"token":"([^"]+)"/)?.[1];
    expect(token).toBeString();
    for (const req of requests) {
      expect(new URL(req.url).search).toBe("");
      expect(req.headers.get("Authorization")).toBe(`Bearer ${token}`);
    }

    const snap = await db.doc(`todos/${ref.id}`).get();
    expect(snap.exists).toBe(true);
    expect(snap.data()).toEqual({ text: "milk", n: 2, done: true });
    expect((await db.doc("todos/none").get()).exists).toBe(false);
    await expect(db.doc("todos/none").update({ a: 1 })).rejects.toMatchObject({
      code: "invalid_argument",
    });

    for (denial of [401, 403, 404]) {
      const failed = Promise.withResolvers<any>();
      db.doc("todos/none").onSnapshot(failed.reject, failed.resolve);
      expect(await failed.promise).toMatchObject({ code: "permission_denied" });
      await expect(ref.get()).rejects.toMatchObject({ code: "permission_denied" });
    }
  });

  test("PATCH toggles the runtime, data survives, admin reads and wipes it", async () => {
    const plan = await create();
    const api = `/api/plans/${plan.slug}.html`;
    await rpc(plan.slug, { op: "set", path: "rows/r1", data: { label: "<b>keep</b>" } });
    expect((await json(await call("PATCH", api, { json: { dynamic: false } }))).dynamic).toBe(
      false,
    );
    expect(await (await visit(plan.url)).text()).toBe(html);
    expect((await rpc(plan.slug, { op: "get", path: "rows/r1" })).status).toBe(401);
    expect((await json(await call("PATCH", api, { json: { dynamic: true } }))).dynamic).toBe(true);

    const headers = { "X-Api-Key": "temporary-admin-test-key" };
    const list = await (await request(`/admin/plans?q=${plan.slug}`, { headers })).text();
    const dataPage = list.match(/href="(\/admin\/plans\/[^/"]+\/data)"/)?.[1];
    if (!dataPage) throw new Error("missing data link");
    const page = await (await request(dataPage, { headers })).text();
    expect(page).toContain("rows/r1");
    expect(page).toContain("&lt;b&gt;keep&lt;/b&gt;");
    expect(page).not.toContain("<b>keep</b>");
    const wiped = await request(`${dataPage}/wipe`, { method: "POST", headers });
    expect(wiped.status).toBe(303);
    expect(await json(await rpc(plan.slug, { op: "get", path: "rows/r1" }))).toEqual({
      exists: false,
    });
  });
});

describe("admin link thumbnails", () => {
  const adminHeaders = { "X-API-Key": process.env.ADMIN_API_KEY!, "X-Requested-With": "Shareit" };
  const admin = (path: string, method = "GET") =>
    app.fetch(new Request("http://localhost/admin/" + path, { headers: adminHeaders, method }));
  test("private screenshots follow the target and survive a failed refresh", async () => {
    const { thumbnailPath } = await import("@/lib/link-thumbnail");
    const target = "https://example.org/test-thumbnail";
    const link = await json(
      await call("POST", "/api/links", { json: { target, slug: "thumb-test" } }),
    );
    const path = "links/" + link.id + "/thumbnail";
    expect((await admin(path)).status).toBe(404);
    await Bun.write(thumbnailPath({ id: String(link.id), target }), "fixture");
    expect((await call("GET", "/admin/" + path)).status).toBe(302);
    expect((await admin(path, "POST")).status).toBe(502);
    const res = await admin(path);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(await res.text()).toBe("fixture");
    const html = await (await admin("links")).text();
    expect(html).toContain('src="/admin/' + path + '"');
    await call("PATCH", "/api/links/thumb-test", {
      json: { target: "https://example.org/changed" },
    });
    expect((await admin(path)).status).toBe(404);
  });
  test("blocks internal addresses and keeps supplied preview images", async () => {
    const { publicAddress, previewImage } = await import("@/lib/link-thumbnail");
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "192.168.0.1",
      "172.16.0.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "0.0.0.0",
      "::ffff:127.0.0.1",
    ])
      expect(publicAddress(ip)).toBe(false);
    const link = {
      id: "video",
      target: "https://youtu.be/PCV59KRO6z8",
      expiresAt: null,
      image: null,
    };
    expect(await previewImage(link)).toContain("i.ytimg.com/vi/PCV59KRO6z8/");
    expect(await previewImage({ ...link, image: "https://example.org/image.jpg" })).toBe(
      "https://example.org/image.jpg",
    );
  });
});

describe("saved link details", () => {
  const headers = { "X-API-Key": process.env.ADMIN_API_KEY!, "Content-Type": "application/json" };
  const admin = (path: string, body?: unknown) =>
    app.fetch(
      new Request("http://localhost/admin/links/" + path + "/details", {
        method: body === undefined ? "GET" : "PATCH",
        headers,
        body: JSON.stringify(body),
      }),
    );

  test("edits are admin-only and cannot change the destination or slug", async () => {
    const link = await json(
      await call("POST", "/api/links", {
        json: { target: "https://example.com/edit", title: "Before" },
      }),
    );
    const id = String(link.id);
    expect(
      (await call("PATCH", "/admin/links/" + id + "/details", { json: { title: "Wrong key" } }))
        .status,
    ).toBe(302);
    for (const patch of [
      { target: "https://example.org" },
      { slug: "changed" },
      { title: "x".repeat(201) },
      { description: "x".repeat(1001) },
    ]) {
      expect((await admin(id, patch)).status).toBe(400);
    }
    expect(await json(await admin(id, { description: "Edited" }))).toMatchObject({
      title: "Before",
      description: "Edited",
      target: link.target,
    });
    expect(await json(await admin(id, { title: "" }))).toMatchObject({
      title: null,
      description: "Edited",
    });
  });

  test("immediate saves reuse an in-flight draft and respect subsequent edits", async () => {
    const original = process.env.OLLAMA_URL;
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let calls = 0;
    const ollama = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        calls++;
        started.resolve();
        await finish.promise;
        return Response.json({
          response: JSON.stringify({ title: "Draft", description: "Generated" }),
        });
      },
    });
    try {
      process.env.OLLAMA_URL = ollama.url.origin;
      const token = crypto.randomUUID();
      const target = "https://example.com/queued";
      const inflight = app.fetch(
        new Request("http://localhost/admin/api/link-suggestions", {
          method: "POST",
          headers: { ...headers, "X-Link-Draft": token },
          body: JSON.stringify({ target }),
        }),
      );
      await started.promise;
      const save = await app.fetch(
        new Request("http://localhost/admin/links", {
          method: "POST",
          headers: { "X-API-Key": process.env.ADMIN_API_KEY! },
          body: new URLSearchParams({
            slug: "queued",
            target,
            generateTitle: "1",
            generateDescription: "1",
            draftToken: token,
          }),
        }),
      );
      expect(save.status).toBe(302);
      const row = await json(await call("GET", "/api/links/queued"));
      const id = String(row.id);
      expect(await json(await admin(id))).toMatchObject({ pending: true });
      // Explicitly clearing an already empty title must still prevent an AI overwrite.
      expect((await admin(id, { title: "" })).status).toBe(200);
      finish.resolve();
      await inflight;
      expect(await json(await admin(id))).toMatchObject({
        pending: false,
        title: null,
        description: "Generated",
      });
      expect(calls).toBe(1);
    } finally {
      finish.resolve();
      ollama.stop(true);
      if (original === undefined) delete process.env.OLLAMA_URL;
      else process.env.OLLAMA_URL = original;
    }
  });
});

describe("admin thumbnails", () => {
  const preview = (path: string) =>
    app.fetch(
      new Request("http://localhost/admin/thumbnails/" + path, {
        headers: { "X-API-Key": process.env.ADMIN_API_KEY! },
      }),
    );

  test("simultaneous requests share one render, unchanged versions persist, and stale renders are dropped", async () => {
    const { cachedThumbnail, clearThumbnail } = await import("@/lib/thumbnail-cache");
    const id = "cache-test";
    let revision = "initial",
      renders = 0;
    const load = async () => ({
      revision,
      render: async () => {
        renders++;
        if (revision === "failure") throw Error("renderer unavailable");
        if (revision === "stale") revision = "replacement";
        return Buffer.from("rendered");
      },
    });
    const get = () => cachedThumbnail("file", id, load);
    const [path, ...others] = await Promise.all(Array.from({ length: 8 }, get));
    expect(path).toBeTruthy();
    expect(others.every((other) => other === path)).toBe(true);
    expect(await get()).toBe(path!);
    expect(renders).toBe(1);
    revision = "failure";
    await expect(get()).rejects.toThrow("renderer unavailable");
    revision = "stale";
    expect(await get()).toBeNull();
    const next = await get();
    expect(next).toBeTruthy();
    expect(next).not.toBe(path);
    expect(await Bun.file(path!).exists()).toBe(false);
    expect(renders).toBe(4);
    await clearThumbnail("file", id);
    expect(await Bun.file(next!).exists()).toBe(false);
  });

  test("plan revisions distinguish same-size edits and a lock never needs the HTML", async () => {
    const { htmlThumbnail } = await import("@/lib/html-thumbnail");
    const id = "plan-revision";
    const path = join(dir, "revision.html");
    await Bun.write(path, "abc");
    await db.$client.execute({
      sql: "INSERT INTO plans (id,slug,title,size,storage_path) VALUES (?,?,?,?,?)",
      args: [id, id, "Revision", 3, path],
    });
    const first = await htmlThumbnail("plan", id);
    expect(first).toBeTruthy();
    await Bun.write(path, "def");
    expect((await htmlThumbnail("plan", id))?.revision).not.toBe(first!.revision);
    await db.$client.execute({
      sql: "UPDATE plans SET password_hash='locked' WHERE id=?",
      args: [id],
    });
    await rm(path);
    expect((await htmlThumbnail("plan", id))?.revision).toBe("protected");
  });

  test("previews require admin access and leave inbox items unread", async () => {
    const { schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const id = "thumbnail-inbox";
    const storagePath = join(dir, "notes.csv");
    await Bun.write(storagePath, "a,b");
    await db
      .insert(schema.inbox)
      .values({ id, filename: "notes.csv", size: 3, mime: "text/csv", storagePath })
      .run();
    expect((await call("GET", "/admin/thumbnails/inbox/" + id)).status).toBe(302);
    const res = await preview("inbox/" + id);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const sharp = (await import("sharp")).default;
    expect(await sharp(await res.arrayBuffer()).metadata()).toMatchObject({
      width: 384,
      height: 216,
      format: "webp",
    });
    expect(
      (await db.select().from(schema.inbox).where(eq(schema.inbox.id, id)).get())?.readAt,
    ).toBeNull();
  });

  test("protected plans render a lock without opening the plan file", async () => {
    const { schema } = await import("@/db");
    const id = "thumbnail-plan";
    await db
      .insert(schema.plans)
      .values({
        id,
        slug: id,
        title: "Private",
        size: 12,
        passwordHash: "protected",
        storagePath: join(dir, "missing.html"),
      })
      .run();
    const res = await preview("plan/" + id);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect((await preview("plan/does-not-exist")).status).toBe(404);
  });
});

test("image uploads get private searchable descriptions and support regeneration and editing", async () => {
  const original = process.env.OLLAMA_URL;
  const sharp = (await import("sharp")).default;
  let requests = 0;
  let preview = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      preview = ((await req.json()) as { images: [string] }).images[0];
      requests++;
      if (requests === 3) return new Response(null, { status: 503 });
      return Response.json({ response: JSON.stringify({ description: "Sunflower " + requests }) });
    },
  });
  try {
    process.env.OLLAMA_URL = server.url.origin;
    const png = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "yellow" },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set("file", new File([new Uint8Array(png)], "image.png", { type: "image/png" }));
    const file = await json(await call("POST", "/api/files", { form }));
    const admin = (path: string, method = "GET", body?: FormData) =>
      app.fetch(
        new Request("http://localhost/admin/files" + path, {
          method,
          body,
          headers: { "x-api-key": "temporary-admin-test-key" },
        }),
      );
    const path = "/" + file.id;
    const status = async () => {
      for (let i = 0; i < 100; i++) {
        const result = await json(await admin(path + "/description"));
        if (result.status !== "pending") return result;
        await Bun.sleep(10);
      }
      throw new Error("Description timed out");
    };
    expect(await status()).toEqual({ status: "idle", description: "Sunflower 1" });
    expect(preview.startsWith("/9j/")).toBe(true);
    const page = await (await admin("?q=Sunflower")).text();
    expect(page).toContain("Sunflower 1");
    expect(page).toContain("Regenerate");
    expect(await (await call("GET", "/api/files/" + file.slug)).text()).not.toContain("Sunflower");
    expect((await call("POST", "/admin/files" + path + "/describe")).status).toBe(302);
    expect((await admin(path + "/describe", "POST")).status).toBe(202);
    expect((await status()).description).toBe("Sunflower 2");
    const edit = new FormData();
    edit.set("description", "My caption");
    expect((await admin(path + "/description", "POST", edit)).status).toBe(302);
    await admin(path + "/describe", "POST");
    expect(await status()).toEqual({ status: "failed", description: "My caption" });
    await admin(path + "/describe", "POST");
    edit.set("description", "Manual override");
    expect((await admin(path + "/description", "POST", edit)).status).toBe(302);
    expect(await status()).toEqual({ status: "idle", description: "Manual override" });
    // The next upload runs after the cancelled job on the same inference queue.
    const next = await json(await call("POST", "/api/files", { form }));
    for (let i = 0; i < 100; i++) {
      if ((await json(await admin("/" + next.id + "/description"))).status !== "pending") break;
      await Bun.sleep(10);
    }
    expect((await json(await admin("/" + next.id + "/description"))).status).toBe("idle");
    expect((await status()).description).toBe("Manual override");
  } finally {
    server.stop(true);
    if (original === undefined) delete process.env.OLLAMA_URL;
    else process.env.OLLAMA_URL = original;
  }
});

test("admins can add, search and clear a non-image description without enabling generation", async () => {
  const file = await json(
    await call("POST", "/api/files", { form: upload("notes.txt", "Notes", "text/plain") }),
  );
  const request = (path: string, body?: FormData) =>
    app.fetch(
      new Request("http://localhost/admin/files" + path, {
        method: body ? "POST" : "GET",
        body,
        headers: { "x-api-key": "temporary-admin-test-key" },
      }),
    );
  const save = (text: string) => {
    const form = new FormData();
    form.set("description", text);
    return request("/" + file.id + "/description", form);
  };
  expect((await save("  Workshop <draft>  ")).status).toBe(302);
  const search = async () => (await request("?q=Workshop")).text();
  const html = await search();
  expect(html).toContain("Workshop &lt;draft&gt;");
  expect(html).toContain('id="edit-' + file.id + '"');
  expect(html).not.toContain('data-describe="' + file.id + '"');
  expect((await request("/" + file.id + "/describe", new FormData())).status).toBe(404);
  expect((await save("x".repeat(501))).status).toBe(400);
  expect((await save("")).status).toBe(302);
  expect(await search()).not.toContain("notes.txt");
});

test("Files upload form accepts a manual description before image generation", async () => {
  const headers = { "x-api-key": "temporary-admin-test-key" };
  const url = "http://localhost/admin/files";
  const page = await (await app.fetch(new Request(url, { headers }))).text();
  const uploadForm = page.split('id="upload-form"')[1]?.split("</form>")[0];
  expect(uploadForm).toMatch(/<textarea[^>]*name="description"[^>]*rows="3"/);
  const body = upload("custom.png", "image", "image/png", { description: "  Custom caption  " });
  expect((await app.fetch(new Request(url, { method: "POST", headers, body }))).status).toBe(302);
  const result = await (
    await app.fetch(new Request(url + "?q=Custom%20caption", { headers }))
  ).text();
  expect(result).toContain("custom.png");
  expect(result).toContain(">Custom caption</span>");
  expect(result).not.toContain(">Generating description…");
});

test("admin tag groups preserve favorites and deduplicate filtered items", async () => {
  const { groups, library } = await import("@/lib/tags");
  const headers = { "X-Api-Key": "temporary-admin-test-key" };
  const post = (path: string, data: Record<string, string>) =>
    request("/admin/tags" + path, { method: "POST", headers, body: new URLSearchParams(data) });
  const group = { action: "save", name: "Test collection", position: "0", color: "#123456" };
  expect((await post("/groups", group)).status).toBe(302);
  const id = String((await groups())[0]!.id);
  expect((await groups())[0]?.name).toBe(group.name);
  expect((await post("/groups", group)).status).toBe(400);
  expect(
    (await post("/groups", { ...group, id, position: "2", name: "Favorites test" })).status,
  ).toBe(302);
  expect((await groups())[2]?.name).toBe("Favorites test");
  const uploadResult = await request("/api/files", {
    method: "POST",
    headers: { "X-Share-Key": key, "X-Share-Tags": '["test-a","test-b"]' },
    body: upload("group-example.txt", "demo", "text/plain"),
  });
  expect(uploadResult.ok).toBe(true);
  await post("", { action: "favorite", tag: "test-a" });
  const body = new URLSearchParams({ action: "move", groupId: id });
  for (const tag of ["test-a", "test-b"]) body.append("tags[]", tag);
  expect((await request("/admin/tags", { method: "POST", headers, body })).status).toBe(302);
  expect((await library()).filter((t) => String(t.groupId) === id)).toHaveLength(2);
  const edit = { action: "save", tag: "test-a", name: "test-a", groupId: id };
  const iconOf = async (name: string) =>
    (await library()).find((t) => t.name === name)?.resolvedIcon;
  expect(await iconOf("test-a")).toBe("folder");
  expect((await post("", { ...edit, icon: "unknown-icon" })).status).toBe(400);
  expect((await post("", { ...edit, icon: "rocket" })).status).toBe(302);
  expect((await post("/groups", { ...group, id, icon: "camera" })).status).toBe(302);
  expect(await iconOf("test-a")).toBe("rocket");
  expect(await iconOf("test-b")).toBe("camera");
  const filePage = await (await request("/admin/files?q=group-example", { headers })).text();
  expect(filePage).toContain('data-icon-name="rocket"');
  expect(filePage).toContain('data-icon-name="camera"');
  expect((await post("", { ...edit, icon: "" })).status).toBe(302);
  expect(await iconOf("test-a")).toBe("camera");
  expect((await request("/admin/tags/icons?q=coffee")).status).toBe(302);
  const choices = await (await request("/admin/tags/icons?q=coffee", { headers })).text();
  expect(choices).toContain('data-choice="coffee"');
  const results = await (await request("/admin/tags?items=&group=" + id, { headers })).text();
  expect(results.match(/group-example.txt/g)).toHaveLength(1);
  expect((await post("/groups", { action: "delete", id })).status).toBe(302);
  expect((await library()).find((t) => t.name === "test-a")).toMatchObject({
    favorite: 1,
    resolvedIcon: null,
    groupId: null,
    uses: 1,
  });
  expect((await post("", { action: "move", groupId: id, "tags[]": "test-a" })).status).toBe(400);
});

test("shared tags support uploads, admin corrections and Ollama regeneration", async () => {
  const { runTagJob } = await import("@/lib/tags");
  const { schema } = await import("@/db");
  await db.delete(schema.tagJobs).run();
  const headers = { "X-Api-Key": "temporary-admin-test-key" };
  const admin = (data: Record<string, string>) =>
    request("/admin/tags", { method: "POST", headers, body: new URLSearchParams(data) });
  expect((await request("/admin/tags")).status).toBe(302);
  expect((await call("GET", "/api/tags", { key: null })).status).toBe(401);
  const post = (tags: string) =>
    request("/api/files", {
      method: "POST",
      headers: { "X-Share-Key": key, "X-Share-Tags": tags },
      body: upload("garden.txt", "demo", "text/plain"),
    });
  expect((await post('[""]')).status).toBe(400);
  expect((await call("POST", "/api/tags", { json: { name: "Flowers" } })).status).toBe(200);
  await admin({ action: "create", name: "roses" });
  const file = await json(await post('[" Garden ","garden"]'));
  const path = "/api/tags/files/" + file.slug;
  const tags = async () => (await json(await call("GET", path))).tags;
  expect(await tags()).toEqual([{ tag: "garden", source: "agent" }]);
  expect((await call("GET", "/api/tags")).headers.get("cache-control")).toBe("no-store");
  const fileRow = (await db.select().from(schema.files).all()).find((f) => f.slug === file.slug)!;
  const editor = "/admin/item-tags/files/" + fileRow.id;
  const edit = (data: Record<string, string>) =>
    request(editor, { method: "POST", headers, body: new URLSearchParams(data) });
  const bulk = (action: string) =>
    request("/admin/settings/auto-tags", {
      method: "POST",
      headers,
      body: new URLSearchParams({ action }),
    });
  expect((await request(editor)).status).toBe(302);
  expect((await request("/admin/item-tags/files/missing", { headers })).status).toBe(404);
  for (const url of ["/admin/files?q=garden", "/admin?q=garden"]) {
    const html = await (await request(url, { headers })).text();
    expect(html).toContain(`data-item-tags="${editor}"`);
    expect(html).toMatch(
      /<ul data-tag-labels[^>]*><li[^>]*><span[^>]*data-icon-name="tag".*?garden<\/li><\/ul>/,
    );
    expect(html).toContain("in-[.share-grid]:hidden");
    expect(html).toContain('id="item-tags"');
  }
  const details = await request(editor, { headers });
  expect(details.headers.get("cache-control")).toContain("no-store");
  expect(await details.text()).toContain("Remove garden (agent)");
  expect(
    (await admin({ kind: "files", id: fileRow.id, action: "add", name: "wrong-place" })).status,
  ).toBe(400);
  expect(await (await request("/admin/settings", { headers })).text()).toContain(
    "Tag untagged shares",
  );
  expect((await edit({ action: "add", name: "owner" })).status).toBe(200);
  const previous = process.env.OLLAMA_URL;
  let prompt = "";
  let offline = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      prompt = await req.text();
      return offline
        ? new Response(null, { status: 503 })
        : Response.json({
            response: JSON.stringify({
              tags: ["garden", "flowers", "roses", "owner", "made-up-topic"],
            }),
          });
    },
  });
  try {
    process.env.OLLAMA_URL = server.url.origin;
    await runTagJob();
    expect(prompt).toContain("garden.txt");
    expect(prompt).not.toContain("flowers");
    expect(await (await call("GET", "/api/tags")).text()).not.toContain("made-up-topic");
    expect(await tags()).toEqual([
      { tag: "flowers", source: "auto" },
      { tag: "garden", source: "agent" },
      { tag: "owner", source: "manual" },
      { tag: "roses", source: "auto" },
    ]);
    const page = await request("/admin/tags?tag=roses", { headers });
    const library = await page.text();
    expect(library).toContain("roses · 1");
    expect(library).not.toContain("garden.txt");
    expect(library).not.toContain("Tag untagged shares");
    expect(library).not.toContain("data-item-tags");
    expect(await (await request(editor, { headers })).text()).toContain("Remove roses (auto)");
    const removed = await (await edit({ remove: "roses" })).text();
    const updated = removed.match(/<template data-labels[^>]*>(.*?)<\/template>/)?.[1];
    expect(updated).toContain(">garden</li>");
    expect(updated).not.toContain(">roses</li>");
    const refreshed = await (await request("/admin/files?q=garden", { headers })).text();
    expect(refreshed).toContain(">flowers</li>");
    expect(refreshed).toContain(">owner</li>");
    expect(refreshed).not.toContain(">roses</li>");
    await edit({ action: "queue" });
    await runTagJob();
    expect(JSON.stringify(await tags())).not.toContain("roses");
    await admin({ action: "rename", tag: "flowers", name: "plants" });
    expect(JSON.stringify(await tags())).toContain("plants");
    await admin({ action: "merge", tag: "plants", name: "garden" });
    expect(await tags()).toEqual([
      { tag: "garden", source: "agent" },
      { tag: "owner", source: "manual" },
    ]);
    await admin({ action: "delete", tag: "garden" });
    expect(await tags()).toEqual([{ tag: "owner", source: "manual" }]);
    offline = true;
    await edit({ action: "queue" });
    await runTagJob();
    expect(await tags()).toEqual([{ tag: "owner", source: "manual" }]);
    expect((await db.select().from(schema.tagJobs).get())?.status).toBe("failed");
    await bulk("retry");
    expect((await db.select().from(schema.tagJobs).get())?.status).toBe("pending");
    const protectedPlan = await json(
      await call("POST", "/api/plans", {
        json: { html: "<title>Secret</title>", password: "password" },
      }),
    );
    await bulk("backfill");
    const plan = (await db.select().from(schema.plans).all()).find(
      (p) => p.slug === protectedPlan.slug,
    )!;
    const protectedEditor = "/admin/item-tags/plans/" + plan.id;
    expect(await (await request(protectedEditor, { headers })).text()).not.toContain("Auto-tag");
    expect(
      (
        await request(protectedEditor, {
          method: "POST",
          headers,
          body: new URLSearchParams({ action: "queue" }),
        })
      ).status,
    ).toBe(400);
    expect((await db.select().from(schema.tagJobs).all()).some((j) => j.resource === plan.id)).toBe(
      false,
    );
  } finally {
    server.stop(true);
    if (previous === undefined) delete process.env.OLLAMA_URL;
    else process.env.OLLAMA_URL = previous;
  }
});

describe("share metadata search", () => {
  const search = async (q: string, options: Record<string, string> = {}) => {
    const res = await call("GET", "/api/search?" + new URLSearchParams({ q, ...options }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    return (await res.json()) as {
      total: number;
      page: number;
      pageSize: number;
      results: {
        slug: string;
        tags: string[];
        title: string;
        type: string;
        url: string;
        expired: boolean;
        date: string;
      }[];
    };
  };
  const slugs = async (q: string) => (await search(q)).results.map((r) => r.slug);

  test("requires a key and rejects invalid filters", async () => {
    expect((await call("GET", "/api/search", { key: null })).status).toBe(401);
    for (const query of [
      "page=0",
      "type=inbox",
      "q=after:2025-02-29",
      "tag=",
      "after=2025-02-01&before=2024-01-01",
    ]) {
      expect((await call("GET", "/api/search?" + query)).status).toBe(400);
    }
  });

  test("ranks exact titles, partial titles, tags and descriptions and filters by UTC date", async () => {
    await db.$client.executeMultiple(`
      INSERT INTO files(id,slug,filename,description,mime,size,storage_path,created_at,expires_at) VALUES
        ('ridge','ridge_42','IMG_42.jpg','Glacial lakes at sunset, 50% ice','image/jpeg',10,'private-path',unixepoch('2025-02-01'),1);
      INSERT INTO shortlinks(id,slug,title,page_title,target,created_at) VALUES
        ('ridge','ridge-title','Glacial',null,'https://example.org/a',1),
        ('ridge2','ridge-travel','Glacial hiking','Alpine guide','https://example.org/b',2),
        ('ridge3','ridge-tag','Travel tips',null,'https://example.org/c',3);
      INSERT INTO tags(name) VALUES('glacial'),('ice fields');
      INSERT INTO resource_tags(kind,resource,tag,source) VALUES
        ('links','ridge3','glacial','auto'),('files','ridge','ice fields','manual');
    `);
    expect(await slugs("GLACIAL")).toEqual([
      "ridge-title",
      "ridge-travel",
      "ridge-tag",
      "ridge_42",
    ]);
    expect(await slugs(SITE + "/f/ridge_42")).toEqual(["ridge_42"]);
    expect(await slugs(SITE + "/f/ridge_42/?utm_source=chat#photo")).toEqual(["ridge_42"]);
    expect(await slugs("alpine example.org/b")).toEqual(["ridge-travel"]);
    expect(await slugs("sunset 50% ridge_42 lakes")).toEqual(["ridge_42"]);
    expect(await slugs('tag:"ice fields" type:image 42')).toEqual(["ridge_42"]);
    expect(await slugs('type:file "sunset lakes"')).toEqual([]);
    expect(await slugs("type:file tag:ice")).toEqual([]);
    const result = await search("fields sunset", {
      tag: "Ice Fields",
      type: "image",
      after: "2025-02-01",
      before: "2025-02-02",
    });
    expect(result.results).toEqual([
      {
        type: "file",
        title: "IMG_42.jpg",
        slug: "ridge_42",
        tags: ["ice fields"],
        expired: true,
        date: "2025-02-01T00:00:00.000Z",
        url: SITE + "/f/ridge_42",
      },
    ]);
    expect(await slugs("sunset ridge_42 before:2025-02-01")).toEqual([]);
    for (const path of ["/admin", "/admin/files"]) {
      const html = await (
        await request(path + "?q=sunset+type:image+fields", {
          headers: { "X-Api-Key": "temporary-admin-test-key" },
        })
      ).text();
      expect(html).toContain("IMG_42.jpg");
    }
    await db.$client.executeMultiple("UPDATE tags SET name='polar' WHERE name='glacial'");
    expect(await slugs("polar type:link")).toEqual(["ridge-tag"]);
    await db.$client.executeMultiple(
      "UPDATE resource_tags SET source='dismissed' WHERE tag='polar'",
    );
    expect(await slugs("polar type:link")).toEqual([]);
    await db.$client.executeMultiple(
      "DELETE FROM tags WHERE name='ice fields'; UPDATE files SET description='Cascades' WHERE id='ridge'",
    );
    expect(await slugs("fields ridge_42")).toEqual([]);
    expect(await slugs("cascades ridge_42")).toEqual(["ridge_42"]);
    await db.$client.executeMultiple("DELETE FROM files WHERE id='ridge'");
    expect(await slugs("cascades ridge_42")).toEqual([]);
    expect(await slugs("glacial")).toEqual(["ridge-title", "ridge-travel"]);
  });

  test("indexes plan titles and snippet metadata and excludes their contents and Inbox", async () => {
    const plan = await json(
      await call("POST", "/api/plans", {
        json: { html: "<title>Arctic proposal</title><p>unindexednarwhal</p>", tags: ["frozen"] },
      }),
    );
    expect(await slugs(SITE + "/p/" + plan.slug + ".html#section")).toEqual([String(plan.slug)]);
    expect(await slugs("type:plan frozen arctic")).toEqual([String(plan.slug)]);
    await db.$client.executeMultiple(`
      INSERT INTO snippets(id,slug,title) VALUES ('arctic','arctic-code','Example');
      INSERT INTO snippet_files(id,snippet_id,filename,language,content) VALUES ('arctic','arctic','icecap.py','python','unindexednarwhal');
      INSERT INTO inbox(id,filename,mime,size,storage_path) VALUES ('narwhal','unindexednarwhal','text/plain',1,'private');
    `);
    expect(await slugs("type:snippet python icecap")).toEqual(["arctic-code"]);
    expect(await slugs("unindexednarwhal")).toEqual([]);
    await db.$client.executeMultiple(
      "UPDATE snippet_files SET filename='tundra.rb',language='ruby' WHERE id='arctic'",
    );
    expect(await slugs("icecap.py")).toEqual([]);
    expect(await slugs("tundra ruby")).toEqual(["arctic-code"]);
    await db.$client.executeMultiple("DELETE FROM snippet_files WHERE id='arctic'");
    expect(await slugs("tundra ruby")).toEqual([]);
    await db.$client.executeMultiple(
      "INSERT INTO share_fts(share_fts,rank) VALUES('integrity-check',1)",
    );
  });

  test("prefers a full title prefix, then a contiguous phrase, then scattered terms", async () => {
    await db.$client.executeMultiple(`
      INSERT INTO polls(id,slug,title,created_at) VALUES
        ('fern1','fern-one','Fern walk times',1),
        ('fern2','fern-two','A fern walk',2),
        ('fern3','fern-three','Walk through the fern garden',3),
        ('fern4','fern-four','Fern walk',0);
    `);
    expect(await slugs("FERN walk")).toEqual(["fern-four", "fern-one", "fern-two", "fern-three"]);
    expect(await slugs('"fern walk"')).toEqual(["fern-four", "fern-one", "fern-two"]);
  });

  test("uses stable pagination with tied dates", async () => {
    await db.$client.executeMultiple(`
      WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n<51)
      INSERT INTO polls(id,slug,title,created_at) SELECT 'paging'||n,'paging'||n,'PaginatedSurvey',1 FROM nums;
    `);
    const first = await search("paginatedsurvey");
    const second = await search("paginatedsurvey", { page: "2" });
    expect(first).toMatchObject({ total: 51, page: 1, pageSize: 50 });
    expect(await search("paginatedsurvey", { page: "3" })).toMatchObject({
      total: 51,
      results: [],
    });
    expect(first.results.length).toBe(50);
    expect(second.results.length).toBe(1);
    expect(new Set([...first.results, ...second.results].map((r) => r.slug)).size).toBe(51);
  });
});

describe("visitor map", () => {
  const BROWSER =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
  const page = async (query: string, ip = "198.51.100.200") => {
    const res = await request(`/admin/visitors?${query}`, {
      headers: { "X-API-Key": "temporary-admin-test-key", "X-Forwarded-For": ip },
    });
    expect(res.status).toBe(200);
    return res.text();
  };

  test("groups located views, and hides bots and the viewer's network until asked", async () => {
    const created = await json(
      await call("POST", "/api/links", {
        json: { target: "https://example.com", slug: "map-test", title: "Map test" },
      }),
    );
    const share = `share=links:${created.id}`;
    const hit = (ip: string, city: string, headers: Record<string, string> = {}) =>
      request("/map-test", {
        redirect: "manual",
        headers: {
          "User-Agent": BROWSER,
          "X-Forwarded-For": ip,
          "CF-IPCountry": "CA",
          "CF-Region": "Quebec",
          "CF-IPCity": Buffer.from(city).toString("latin1"),
          "CF-IPLatitude": "45.5",
          "CF-IPLongitude": "-73.5",
          ...headers,
        },
      });
    await hit("192.0.2.1", "Montréal");
    await hit("192.0.2.2", "Montreal");
    await hit("192.0.2.3", "Laval", { "User-Agent": "Slackbot-LinkExpanding 1.0" });
    await hit("2001:db8:1:2::a", "Gatineau");
    await hit("192.0.2.4", "Nowhere", { "CF-IPCountry": "XX" });

    const cities = await page(share);
    expect(cities).toContain("4 views from 4 visitors in 1 country, 1 without a location.");
    expect(cities).not.toContain("Laval");
    expect(cities).toContain("Gatineau");
    expect(cities).not.toContain("Nowhere");
    // Accented and plain spellings are one place.
    expect(
      cities.match(/data-views="2 views" data-place="Montreal, Quebec, Canada"/g),
    ).toHaveLength(1);

    expect(await page(`${share}&bots=1`)).toContain("Laval");
    // Another address in the viewer's /64 is still the viewer.
    expect(await page(share, "2001:db8:1:2::b")).not.toContain("Gatineau");
    expect(await page(`${share}&mine=1`, "2001:db8:1:2::b")).toContain("Gatineau");
    const countries = await page(`${share}&level=country`);
    expect(countries).toContain('data-views="3 views" data-place="Canada"');
    expect(countries).toMatch(/world\.svg\?v=\w+#CA"/);
    await page("level=nope&days=-1&share=x");

    expect(await page(`${share}&days=1`)).toContain("Gatineau");
    try {
      setSystemTime(new Date(Date.now() + 25 * 60 * 60 * 1000));
      expect(await page(`${share}&days=1`)).not.toContain("Gatineau");
      expect(await page(`${share}&days=7`)).toContain("Gatineau");
    } finally {
      setSystemTime();
    }
  });

  test("needs an admin", async () => {
    expect((await request("/admin/visitors")).headers.get("location")).toBe("/login");
  });
});

describe("video shares", () => {
  const headers = { "X-API-Key": process.env.ADMIN_API_KEY! };
  const slug = "video-test-123";
  const content = "0000ftypisom0123456789";
  const send = (data: string, fields: Record<string, string> = {}) =>
    request("/admin/videos", {
      method: "POST",
      headers,
      body: upload("clip.mp4", data, "video/mp4", {
        slug,
        token: "",
        offset: "0",
        total: String(data.length),
        description: "<test>",
        ...fields,
      }),
    });

  test("authenticated uploads validate the container, size and upload offset", async () => {
    expect((await request("/admin/videos", { method: "POST" })).status).toBe(302);
    expect((await send("not a video")).status).toBe(400);
    expect((await send(content, { total: String(10 * 1024 ** 3 + 1) })).status).toBe(413);
    expect(
      (await send(content, { token: "missing", offset: "1", total: String(content.length + 1) }))
        .status,
    ).toBe(400);
  });

  test("chunks publish only when complete and cannot be replayed", async () => {
    const { chunkSize } = await import("@/lib/videos");
    const fields = { slug: "video-parts", total: String(chunkSize + 3) };
    const first = await send(content.padEnd(chunkSize, "0"), fields);
    const { token } = (await first.json()) as { token: string };
    expect(token).toBeTruthy();
    const saved = await request("/admin/videos/uploads/" + token, { headers });
    expect(await saved.json()).toMatchObject({ offset: chunkSize, total: chunkSize + 3 });
    expect((await request("/admin/videos/uploads/" + token)).status).toBe(302);
    const path = "/v/video-parts/media";
    expect((await request(path)).status).toBe(404);
    const finish = () => send("end", { ...fields, token, offset: String(chunkSize) });
    expect((await finish()).status).toBe(201);
    expect((await finish()).status).toBe(400);
    expect((await request(path)).status).toBe(404);
    expect((await request("/f/video-parts")).status).toBe(404);
    expect((await request("/v/video-parts/play", { method: "POST" })).status).toBe(404);
    expect(await (await request("/v/video-parts")).text()).toContain("Preparing your video");
    const { stagingDir, cleanupVideos, jobFor } = await import("@/lib/videos");
    const { drainVideos } = await import("@/lib/video-worker");
    const source = Bun.file(join(stagingDir(token), "source"));
    expect(await source.slice(chunkSize - 1).text()).toBe("0end");
    const future = Date.now() + 8 * 86400000;
    await cleanupVideos(future);
    expect(await source.exists()).toBe(true);
    await drainVideos();
    expect((await jobFor(token))?.state).toBe("failed");
    expect(await (await request("/v/video-parts")).text()).not.toContain("FFprobe");
    const retry = () => request("/admin/videos/" + token + "/retry", { method: "POST", headers });
    expect((await retry()).status).toBe(303);
    expect((await retry()).status).toBe(409);
    await drainVideos();
    await cleanupVideos();
    expect(await source.exists()).toBe(true);
    await cleanupVideos(future);
    expect((await jobFor(token))?.state).toBe("abandoned");
    expect(await readdir(process.env.VIDEO_TEMP_DIR!)).not.toContain("video-" + token);
    expect((await retry()).status).toBe(409);
  });

  test("abandoned partial uploads expire without touching recent files", async () => {
    const { chunkSize, cleanupVideos, uploadStatus } = await import("@/lib/videos");
    const first = await send(content.padEnd(chunkSize, "0"), {
      slug: "unfinished",
      total: String(10 * 1024 ** 3),
    });
    const { token } = (await first.json()) as { token: string };
    expect(token).toBeTruthy();
    await cleanupVideos(Date.now() + 6 * 86400000);
    expect((await uploadStatus(token))?.offset).toBe(chunkSize);
    await cleanupVideos(Date.now() + 8 * 86400000);
    expect(await uploadStatus(token)).toBeUndefined();
  });

  test.skipIf(!Bun.which("ffmpeg") || !Bun.which("ffprobe"))(
    "transcode, verify, remove source and serve a poster",
    async () => {
      const path = join(dir, "tiny.mp4");
      const result = Bun.spawnSync([
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=320x240:duration=1",
        "-c:v",
        "libx264",
        path,
      ]);
      expect(result.exitCode).toBe(0);
      const body = new FormData();
      body.set("file", Bun.file(path), "tiny.mp4");
      body.set("token", "");
      body.set("offset", "0");
      body.set("total", String(Bun.file(path).size));
      body.set("slug", "tiny");
      const response = await request("/admin/videos", { method: "POST", headers, body });
      expect(response.status).toBe(201);
      const status = async () => await (await request("/v/tiny/status")).json();
      expect(await status()).toMatchObject({ state: "queued" });
      const { drainVideos } = await import("@/lib/video-worker");
      await drainVideos();
      expect(await status()).toMatchObject({ state: "ready" });
      expect(await readdir(process.env.VIDEO_TEMP_DIR!)).toEqual([]);
      const poster = await request("/v/tiny/poster.jpg");
      expect(poster.headers.get("content-type")).toBe("image/jpeg");
      expect((await poster.arrayBuffer()).byteLength).toBeGreaterThan(0);
      expect(await (await request("/v/tiny")).text()).toContain("/v/tiny/poster.jpg");
      const media = await request("/v/tiny/media", { headers: { Range: "bytes=0-255" } });
      expect(media.status).toBe(206);
      expect(await media.text()).toContain("moov");
    },
  );

  test("legacy player links, byte ranges, playback tracking and expiry", async () => {
    const created = await call("POST", "/api/files", {
      form: upload("clip.mp4", content, "video/mp4", { slug }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ url: SITE + "/f/" + slug });
    expect((await send(content)).status).toBe(409);
    const path = "/v/" + slug;
    const adminPage = await (await request("/admin/videos?q=" + slug, { headers })).text();
    expect(adminPage).toContain(SITE + path);
    expect(await (await request("/admin/files?q=" + slug, { headers })).text()).not.toContain(
      "clip.mp4",
    );
    expect(await (await request("/admin?q=" + slug, { headers })).text()).toContain(SITE + path);
    expect((await request("/admin/palette")).status).toBe(302);
    const palette = await request("/admin/palette?q=" + slug, { headers });
    expect(palette.headers.get("cache-control")).toBe("private, no-store");
    expect(await palette.json()).toMatchObject({
      shares: [{ type: "video", url: SITE + path }],
    });
    const page = await (await request(path)).text();
    expect(page).toContain("video.core.min.js?v=");
    expect(page).toContain("video-js.min.css?v=");
    expect(page).not.toContain("&lt;test&gt;");
    expect(page).not.toContain("<test>");
    const search = await call("GET", "/api/search?type=video&q=" + encodeURIComponent(SITE + path));
    expect(await search.json()).toMatchObject({
      total: 1,
      results: [{ type: "file", url: SITE + "/f/" + slug, playerUrl: SITE + path }],
    });
    const media = path + "/media";
    const range = (value: string) => request(media, { headers: { Range: value } });
    expect(await (await request(media)).text()).toBe(content);
    const partial = await range("bytes=4-7");
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 4-7/" + content.length);
    expect(await partial.text()).toBe("ftyp");
    expect(await (await range("bytes=-4")).text()).toBe("6789");
    expect(await (await range("bytes=12-")).text()).toBe("0123456789");
    expect((await range("bytes=999-")).status).toBe(416);
    const row = await db.$client.execute({
      sql: "SELECT id FROM files WHERE slug=?",
      args: [slug],
    });
    const id = String(row.rows[0]!.id);
    const events = async () =>
      (
        await db.$client.execute({
          sql: "SELECT action FROM events WHERE resource_id=?",
          args: [id],
        })
      ).rows.map((r) => r.action);
    expect(await events()).toEqual([]);
    expect((await request(path + "/play", { method: "POST" })).status).toBe(204);
    expect(await events()).toEqual(["play"]);
    const expire = () => request("/admin/videos/" + id + "/expire", { headers, method: "POST" });
    expect((await expire()).headers.get("location")).toBe("/admin/videos");
    expect((await request(path)).status).toBe(404);
    expect((await range("bytes=0-1")).status).toBe(404);
    expect((await request(path + "/play", { method: "POST" })).status).toBe(404);
    await expire();
    expect((await request(path)).status).toBe(200);
    expect(await (await request("/f/" + slug)).text()).toBe(content);
  });
});

test("album photo auto-tagging uses a stripped JPEG and the vision model", async () => {
  const sharp = (await import("sharp")).default;
  const { schema } = await import("@/db");
  const { runTagJob } = await import("@/lib/tags");
  await call("POST", "/api/tags", { json: { name: "ocean" } });
  await call("POST", "/api/albums", { json: { title: "Vacation", slug: "visual-test" } });
  await db.delete(schema.tagJobs).run();
  const original = await sharp({
    create: { width: 1600, height: 800, channels: 3, background: "blue" },
  })
    .withExif({ IFD0: { Artist: "private-artist" } })
    .jpeg()
    .toBuffer();
  const form = new FormData();
  form.set("file", new File([original], "IMG_001.jpg", { type: "image/jpeg" }));
  const photo = await json(await call("POST", "/api/albums/visual-test/photos", { form }));
  const previous = process.env.OLLAMA_URL;
  const model = process.env.OLLAMA_IMAGE_MODEL;
  let body = "";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      body = await req.text();
      return Response.json({ response: JSON.stringify({ tags: ["ocean", "unknown-visual-tag"] }) });
    },
  });
  try {
    process.env.OLLAMA_URL = server.url.origin;
    process.env.OLLAMA_IMAGE_MODEL = "test-vision";
    await runTagJob();
    const { images, prompt, model: selected } = JSON.parse(body);
    expect(selected).toBe("test-vision");
    expect(JSON.parse(prompt).allowed).toContain("ocean");
    expect(prompt).toContain("Vacation");
    expect(prompt).toContain("IMG_001.jpg");
    expect(prompt).not.toContain("private-artist");
    expect(images).toHaveLength(1);
    const preview = await sharp(Buffer.from(images[0], "base64")).metadata();
    expect(preview).toMatchObject({ format: "jpeg", width: 384, height: 192 });
    expect(preview.exif).toBeUndefined();
    expect((await json(await call("GET", "/api/tags/photos/" + photo.id))).tags).toEqual([
      { tag: "ocean", source: "auto" },
    ]);
  } finally {
    server.stop(true);
    if (previous === undefined) delete process.env.OLLAMA_URL;
    else process.env.OLLAMA_URL = previous;
    if (model === undefined) delete process.env.OLLAMA_IMAGE_MODEL;
    else process.env.OLLAMA_IMAGE_MODEL = model;
  }
});
