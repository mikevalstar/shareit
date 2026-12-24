import { objectKey, r2 } from "./storage";

// Only send passive formats inline without Shareit's sandbox and nosniff headers.
export function directFileDisposition(mime: string, size: number) {
  if (/^image\/(?:png|jpeg|gif|webp|avif|bmp|heic|heif|tiff|x-icon)$/i.test(mime)) return "inline";
  if (size < 1024 * 1024 || /(?:html|xml|svg)/i.test(mime)) return null;
  return /^(?:application\/pdf|text\/plain|(?:audio|video)\/[-\w.+]+)$/i.test(mime)
    ? "inline"
    : "attachment";
}

export function disposition(mode: "inline" | "attachment", filename: string) {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `${mode}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

// Call only after Shareit has authorized the request. Never cache a bearer URL
// on the stable share route. Expired owner previews stay on the private proxy.
export function directDownload(
  method: string,
  path: string,
  expiresAt: Date | null,
  type: string,
  contentDisposition?: string,
) {
  if (!r2) return null;
  const expiresIn = expiresAt
    ? Math.min(300, Math.floor((expiresAt.getTime() - Date.now()) / 1000))
    : 300;
  if (expiresIn < 1) return null;
  const location = r2.presign(objectKey(path), {
    method: method === "HEAD" ? "HEAD" : "GET",
    expiresIn,
    type,
    contentDisposition,
  });
  return new Response(null, {
    status: 307,
    headers: {
      Location: location,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
