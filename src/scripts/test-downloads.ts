import assert from "node:assert/strict";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";

// The child process has a private database and a loopback S3 endpoint.
assert(process.env.DB_PATH?.endsWith("/test.db") && !process.env.TURSO_DB_URL);
const thumbs = new Map<string, Uint8Array>();
let renders = 0;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const { pathname, searchParams } = new URL(req.url);
    if (searchParams.has("list-type"))
      return new Response("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
    if (!pathname.includes("/uploads/thumbnails/")) return new Response("fixture");
    if (req.method === "PUT") {
      renders++;
      thumbs.set(pathname, await req.bytes());
      return new Response(null, { headers: { ETag: '"fixture"' } });
    }
    return thumbs.has(pathname)
      ? new Response(thumbs.get(pathname))
      : new Response(null, { status: 404 });
  },
});
try {
  Object.assign(process.env, {
    STORAGE_BACKEND: "r2",
    R2_BUCKET: "shareit-test",
    R2_ENDPOINT: server.url.origin,
    R2_ACCESS_KEY_ID: "fixture",
    R2_SECRET_ACCESS_KEY: "fixture",
    ADMIN_API_KEY: "owner",
  });
  const { db } = await import("@/db");
  await migrate(db, { migrationsFolder: join(import.meta.dir, "../../drizzle") });
  const { default: app } = await import("@/index");
  const request = (path: string, init?: RequestInit) =>
    app.fetch(new Request("http://localhost" + path, init));
  const signed = async (path: string) => {
    const res = await request(path);
    assert.equal(res.status, 307);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    const url = new URL(res.headers.get("location")!);
    assert.equal(url.origin, server.url.origin);
    assert(url.searchParams.has("X-Amz-Signature"));
    return url;
  };
  await db.$client.executeMultiple(`
 INSERT INTO files(id,slug,filename,mime,size,storage_path,expires_at) VALUES
 ('small','small','a.txt','text/plain',120,'uploads/a',NULL),
 ('image','image','lake.png','image/png',120,'uploads/b',NULL),
 ('large','large','winter notes.zip','application/zip',1048576,'uploads/c',unixepoch()+90),
 ('svg','svg','lake.svg','image/svg+xml',2000000,'uploads/d',NULL),
 ('expired','expired','old.png','image/png',120,'uploads/e',1);
 INSERT INTO albums(id,slug,title) VALUES('lake','lake','Lake');
 INSERT INTO photos(id,album_id,filename,ext,mime,size,width,height,exif) VALUES('blue','lake','blue.png','png','image/png',12,2,2,'{}');
 `);
  const preview = "/admin/thumbnails/file/small";
  assert.equal((await request(preview)).status, 302);
  assert.equal(renders, 0);
  const adminPreview = async () => {
    const res = await request(preview, { headers: { "X-API-Key": "owner" } });
    assert.equal(res.status, 307);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const url = new URL(res.headers.get("location")!);
    assert(url.searchParams.has("X-Amz-Signature"));
    assert(thumbs.has(url.pathname));
    return url.pathname;
  };
  const [first, second] = await Promise.all([adminPreview(), adminPreview()]);
  assert.equal(first, second);
  assert.equal(await adminPreview(), first);
  assert.equal(renders, 1);
  assert.equal((await request(preview)).status, 302);
  const image = await signed("/f/image");
  assert.equal(image.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(image.searchParams.get("response-content-type"), "image/png");
  const large = await signed("/f/large");
  const ttl = Number(large.searchParams.get("X-Amz-Expires"));
  assert(ttl > 0 && ttl <= 90);
  assert.match(
    large.searchParams.get("response-content-disposition")!,
    /^attachment; filename="winter notes.zip"/,
  );
  for (const slug of ["small", "svg"]) {
    const response = await request("/f/" + slug);
    assert.equal(response.headers.get("Content-Security-Policy"), "sandbox");
    assert.equal(await response.text(), "fixture");
  }
  assert.equal((await request("/f/expired")).status, 404);
  const path = "/a/lake/blue/";
  for (const name of ["thumb.webp", "display.jpg", "original"]) {
    const url = await signed(path + name);
    assert.equal(
      url.pathname,
      "/shareit-test/uploads/albums/lake/blue/" + (name === "original" ? "original.png" : name),
    );
  }
  assert.equal(
    (await db.$client.execute("SELECT count(*) n FROM events WHERE action='download'")).rows[0]?.n,
    5,
  );
  await db.$client.execute("UPDATE albums SET expires_at=1");
  assert.equal((await request(path + "thumb.webp")).status, 404);
  const owner = await request(path + "thumb.webp", { headers: { "X-Api-Key": "owner" } });
  assert.equal(owner.headers.get("cache-control"), "private, no-store");
  assert.equal(await owner.text(), "fixture");
} finally {
  server.stop(true);
}
