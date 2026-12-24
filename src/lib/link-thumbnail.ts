import { r2, storedFile, putFile } from "@/lib/storage";
import { resolve4 } from "node:dns/promises";
import { mkdir, rename, rm } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import ipaddr from "ipaddr.js";
import sharp from "sharp";
import { isExpired } from "./api-fields";
import { isRaster } from "./file-thumbnail";
import { youtubeId } from "./youtube";

type Link = { id: string; target: string; image: string | null; expiresAt: Date | null };
const directory = join(process.env.UPLOAD_DIR ?? "./uploads", "link-thumbnails");
const jobs = new Map<string, Promise<boolean>>();
let tail = Promise.resolve(false);
const retryAfter = new Map<string, number>();

// Preserve existing capture keys. A supplied image has its own revision so
// changing it cannot overwrite a screenshot explicitly taken by the owner.
export function thumbnailPath(link: Pick<Link, "id" | "target">, image?: string | null) {
  const source = image
    ? JSON.stringify([link.id, link.target, image])
    : link.id + "\n" + link.target;
  return join(directory, new Bun.CryptoHasher("sha256").update(source).digest("hex") + ".webp");
}

function fallbackImage(link: Link) {
  const id = youtubeId(new URL(link.target));
  return link.image || (id ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : null);
}

export async function previewImage(link: Link) {
  const url = "/admin/links/" + link.id + "/thumbnail";
  if (jobs.has(thumbnailPath(link))) return url;
  const image = fallbackImage(link);
  try {
    if (await savedThumbnailPath(link)) return url;
    // Old links may predate preview storage. Never launch a screenshot on a
    // dashboard read. Only copy the image URL and show the original meanwhile.
    if (image) void queueThumbnail(link);
  } catch {
    // A temporary store error should not break the dashboard or trigger a recapture.
  }
  return image;
}

export function publicAddress(ip: string) {
  return (
    ipaddr.IPv4.isValid(ip) &&
    ipaddr.IPv4.parse(ip).range() === "unicast" &&
    !Object.values(networkInterfaces()).some((entries) =>
      entries?.some((entry) => entry.address === ip),
    )
  );
}

// Chromium stays offline. Resolve and pin each GET (including redirects and assets)
// to a public address without forwarding browser cookies or other request headers.
function reader(signal: AbortSignal, excluded?: string) {
  let requests = 64,
    remaining = 16 * 1024 * 1024;
  return async (url: URL) => {
    for (let hop = 0; hop < 5; hop++) {
      if (
        (excluded && url.href.split("#")[0] === excluded) ||
        --requests < 0 ||
        remaining <= 0 ||
        url.port ||
        url.username ||
        url.password ||
        !["http:", "https:"].includes(url.protocol)
      )
        throw new Error("Unsupported request");
      const [ip] = await resolve4(url.hostname);
      if (!ip || !publicAddress(ip)) throw new Error("Non-public destination");
      signal.throwIfAborted();
      const client = url.protocol === "https:" ? https : http;
      const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
        client
          .get(
            {
              hostname: ip,
              servername: url.hostname,
              agent: false,
              signal,
              path: url.pathname + url.search,
              headers: {
                Host: url.host,
                "Accept-Encoding": "identity",
                "User-Agent": "Mozilla/5.0 (compatible; ShareitThumbnail/1.0)",
              },
            },
            resolve,
          )
          .on("error", reject);
      });
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        url = new URL(res.headers.location, url);
        continue;
      }
      if (status !== 200) {
        res.destroy();
        throw new Error("Page unavailable");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of res) {
        size += chunk.length;
        remaining -= chunk.length;
        if (size > 4 * 1024 * 1024 || remaining < 0) throw new Error("Page too large");
        chunks.push(chunk);
      }
      return { url, body: Buffer.concat(chunks), contentType: res.headers["content-type"] || "" };
    }
    throw new Error("Too many redirects");
  };
}

export async function screenshot(target: string) {
  const controller = new AbortController();
  const read = reader(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
  const doc = await read(new URL(target));
  if (!/^text\/html\b/i.test(doc.contentType)) throw new Error("Expected HTML");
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
    let first = true;
    await page.route("**/*", async (route) => {
      try {
        const req = route.request();
        if (first && req.resourceType() === "document") {
          first = false;
          return await route.fulfill({ body: doc.body, contentType: doc.contentType });
        }
        if (req.method() !== "GET" || !["stylesheet", "image", "font"].includes(req.resourceType()))
          return await route.abort();
        const asset = await read(new URL(req.url()));
        await route.fulfill({
          body: asset.body,
          contentType: asset.contentType,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    await page.goto(doc.url.href, { waitUntil: "domcontentloaded", timeout: 8000 });
    await page.waitForLoadState("load", { timeout: 4000 }).catch(() => {});
    const png = await page.screenshot({ timeout: 4000, animations: "disabled" });
    return await sharp(png).resize(384, 216).webp({ quality: 80 }).toBuffer();
  } finally {
    controller.abort();
    await browser.close();
  }
}

async function copyImage(image: string, target: string) {
  // Ignore fragments, including in redirects. Supplying a preview must never
  // cause the background worker to visit a single-use link destination.
  const read = reader(AbortSignal.timeout(15000), new URL(target).href.split("#")[0]);
  const { body } = await read(new URL(image));
  if (!isRaster(body.subarray(0, 16))) throw new Error("Unsupported thumbnail format");
  return sharp(body, { limitInputPixels: 16_000_000 })
    .rotate()
    .resize(384, 216, { fit: "cover" })
    .timeout({ seconds: 4 })
    .webp({ quality: 80 })
    .toBuffer();
}

export function queueThumbnail(link: Link, { refresh = false } = {}) {
  const image = refresh ? null : fallbackImage(link);
  const file = thumbnailPath(link, image);
  const running = jobs.get(file);
  if (running) return running;
  if (
    jobs.size >= 32 ||
    isExpired(link.expiresAt) ||
    process.env.LINK_SCREENSHOTS === "off" ||
    (image && (retryAfter.get(file) ?? 0) > Date.now())
  )
    return Promise.resolve(false);
  const job = tail.then(async () => {
    try {
      // Check inside the shared job. Only an explicit refresh may revisit a
      // captured destination, even after a restart or a slow storage lookup.
      if (!refresh && (await storedFile(file).exists())) return true;
      if (isExpired(link.expiresAt)) return false;
      const bytes = image ? await copyImage(image, link.target) : await screenshot(link.target);
      if (r2) {
        await putFile(file, bytes);
        return true;
      }
      await mkdir(directory, { recursive: true });
      await Bun.write(file + ".tmp", bytes);
      await rename(file + ".tmp", file);
      return true;
    } catch {
      if (image) {
        if (retryAfter.size >= 256) retryAfter.delete(retryAfter.keys().next().value!);
        retryAfter.set(file, Date.now() + 10 * 60_000);
      }
      if (!r2) await rm(file + ".tmp", { force: true }).catch(() => {});
      return false;
    } finally {
      jobs.delete(file);
    }
  });
  jobs.set(file, job);
  tail = job;
  return job;
}

export async function savedThumbnailPath(link: Link) {
  const file = thumbnailPath(link);
  await jobs.get(file);
  if (await storedFile(file).exists()) return file;
  const image = fallbackImage(link);
  if (!image) return null;
  const copy = thumbnailPath(link, image);
  return (await storedFile(copy).exists()) ? copy : null;
}
