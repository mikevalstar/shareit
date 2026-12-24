import { objectKey, r2, storedFile } from "@/lib/storage";
import type { Thumbnail } from "@/lib/thumbnail-cache";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/db";
import { isExpired } from "./api-fields";
import { siteDir, validSitePath } from "./sites";

const origin = "https://preview.invalid";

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

export async function htmlThumbnail(kind: "site" | "plan", id: string): Promise<Thumbnail | null> {
  if (kind === "site") {
    const row = await db.select().from(schema.sites).where(eq(schema.sites.id, id)).get();
    if (!row || isExpired(row.expiresAt)) return null;
    const revision = row.deploymentId ?? row.id;
    return {
      revision,
      async render() {
        const root = siteDir(revision);
        const index = storedFile(join(root, "index.html"));
        if ((await index.stat()).size > 8 * 1024 * 1024) return null;
        return render(Buffer.from(await index.arrayBuffer()), root);
      },
    };
  }

  const row = await db.select().from(schema.plans).where(eq(schema.plans.id, id)).get();
  if (!row) return null;
  if (row.passwordHash) {
    return { revision: "protected", render: () => sharp(lock).webp().toBuffer() };
  }

  // PUT replaces the same path. Even equal-size edits within a second must invalidate
  // the screenshot. R2 provides the object revision via HEAD without fetching the HTML.
  if (r2) {
    const file = r2.file(objectKey(row.storagePath));
    const { etag } = await file.stat();
    if (!etag) return null;
    return {
      revision: etag,
      render: async () => render(Buffer.from(await file.arrayBuffer())),
    };
  }
  const html = Buffer.from(await storedFile(row.storagePath).arrayBuffer());
  return {
    revision: new Bun.CryptoHasher("sha256").update(html).digest("hex"),
    render: () => render(html),
  };
}
