import { storedFile } from "@/lib/storage";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { isExpired } from "./api-fields";
import { siteDir, validSitePath } from "./sites";

const origin = "https://preview.invalid";
const cache = new Map<string, { revision: string; image: Buffer }>();

const lock = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216">
  <rect width="384" height="216" fill="#e3f4f1"/>
  <circle cx="192" cy="88" r="58" fill="#fff"/>
  <path d="M173 86V72a19 19 0 0 1 38 0v14" fill="none" stroke="#0c7169" stroke-width="8"/>
  <rect x="158" y="81" width="68" height="46" rx="9" fill="#0c7169"/>
  <path d="M192 99v10" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
  <text x="192" y="181" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold" fill="#134c49">Protected plan</text>
</svg>`);

async function render(html: Buffer, root?: string) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    channel: "chrome",
    chromiumSandbox: true,
    timeout: 7000,
    proxy: { server: "http://127.0.0.1:9", bypass: "<-loopback>" },
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    let initial = true;
    let requests = 64;
    let budget = 16 * 1024 * 1024;
    // Serve bytes from the immutable deployment, never file: URLs or tracked public routes.
    await page.route("**/*", async (route) => {
      try {
        const req = route.request();
        if (initial && req.resourceType() === "document") {
          initial = false;
          return await route.fulfill({
            body: html,
            contentType: "text/html; charset=utf-8",
            headers: {
              "Content-Security-Policy":
                "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'self'",
            },
          });
        }
        const url = new URL(req.url());
        if (
          !root ||
          url.origin !== origin ||
          --requests < 0 ||
          !["image", "stylesheet", "font"].includes(req.resourceType())
        )
          return await route.abort();
        const path = decodeURIComponent(url.pathname.slice(1));
        if (!validSitePath(path)) return await route.abort();
        const asset = storedFile(join(root, path));
        if ((budget -= (await asset.stat()).size) < 0) return await route.abort();
        await route.fulfill({
          contentType: Bun.file(path).type,
          body: Buffer.from(await asset.arrayBuffer()),
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    await page.goto(origin + "/", { timeout: 7000 });
    const png = await page.screenshot({ timeout: 4000, animations: "disabled" });
    return await sharp(png).resize(384, 216).webp({ quality: 82 }).toBuffer();
  } finally {
    await browser.close();
  }
}

async function siteRoot(id: string) {
  const row = await db.select().from(schema.sites).where(eq(schema.sites.id, id)).get();
  return row && !isExpired(row.expiresAt) ? siteDir(row.deploymentId ?? row.id) : null;
}

function plan(id: string) {
  return db.select().from(schema.plans).where(eq(schema.plans.id, id)).get();
}

export async function htmlThumbnail(kind: "site" | "plan", id: string): Promise<Buffer | null> {
  const key = kind + ":" + id;
  const previous = cache.get(key);
  let root: string | undefined;
  let html: Buffer;
  let revision: string;
  if (kind === "site") {
    const dir = await siteRoot(id);
    if (!dir) return null;
    if (previous?.revision === dir) return previous.image;
    revision = root = dir;
    const index = storedFile(join(root, "index.html"));
    if ((await index.stat()).size > 8 * 1024 * 1024) return null;
    html = Buffer.from(await index.arrayBuffer());
  } else {
    const row = await plan(id);
    if (!row) return null;
    if (row.passwordHash) {
      cache.delete(key);
      return sharp(lock).webp().toBuffer();
    }
    html = Buffer.from(await storedFile(row.storagePath).arrayBuffer());
    const current = await plan(id);
    if (!current || current.passwordHash) return null;
    // SQLite timestamps are only accurate to a second. A fast second PUT must invalidate.
    revision = new Bun.CryptoHasher("sha256").update(html).digest("hex");
    if (previous?.revision === revision) return previous.image;
  }
  const image = await render(html, root);
  if (kind === "site") {
    if ((await siteRoot(id)) !== root) return null;
  } else {
    const latest = await plan(id);
    if (!latest || latest.passwordHash) return null;
  }
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  cache.set(key, { revision, image });
  return image;
}
