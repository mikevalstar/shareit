import { youtubeId, youtubeVideo } from "./youtube";

export async function linkPreview(url: string, signal: AbortSignal) {
  const destination = new URL(url);
  const id = youtubeId(destination);
  if (id) {
    const video = await youtubeVideo(destination, signal);
    if (video) return { ...video, image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  }
  const cred = process.env.URLMETA_BEARER;
  if (!cred) return null;
  const basic = cred.includes(":") ? Buffer.from(cred).toString("base64") : cred;
  const res = await fetch(`https://api.urlmeta.org/?url=${encodeURIComponent(url)}`, {
    headers: { Authorization: `Basic ${basic}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    result?: { status?: string };
    meta?: { title?: string; description?: string; image?: string };
  };
  if (data.result?.status !== "OK") return null;
  const meta = data.meta;
  return {
    title: typeof meta?.title === "string" ? meta.title.slice(0, 500) : null,
    description: typeof meta?.description === "string" ? meta.description.slice(0, 1000) : null,
    image:
      typeof meta?.image === "string" &&
      /^https?:\/\//i.test(meta.image) &&
      meta.image.length <= 2000
        ? meta.image
        : null,
  };
}
