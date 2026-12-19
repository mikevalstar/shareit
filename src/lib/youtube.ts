import { z } from "zod";

export function youtubeId(url: URL) {
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const details = z.object({
  videoId: z.string(),
  title: z.string().trim().min(1).max(500),
  author: z.string().trim().max(200),
  shortDescription: z.string().default(""),
  lengthSeconds: z.coerce.number().int().nonnegative().optional(),
});

export function parseWatchPage(html: string, id: string) {
  const raw = /var ytInitialPlayerResponse\s*=\s*(\{.*?\})\s*;\s*(?:<\/script>|var )/s.exec(
    html,
  )?.[1];
  if (!raw) return null;
  let player;
  try {
    player = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = details.safeParse(player?.videoDetails);
  if (!result.success || result.data.videoId !== id) return null;
  const video = result.data;
  // Keep the creator's introduction and chapter headings, skipping link lists and footers.
  const description = video.shortDescription
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.endsWith(":") &&
        !/https?:\/\/|^(@|#|[-_=]{3}|subscribe\b|follow me\b)/i.test(line),
    )
    .join(" ")
    .slice(0, 1000);
  return {
    title: video.title,
    channel: video.author,
    description,
    durationSeconds: video.lengthSeconds,
  };
}

const embed = z.object({ title: details.shape.title, author_name: details.shape.author });
type Video = NonNullable<ReturnType<typeof parseWatchPage>>;
const cache = new Map<string, { expires: number; video: Video }>();

// Only request fixed YouTube endpoints with a validated ID. Reuse the preview during generation.
export async function youtubeVideo(url: URL, signal: AbortSignal): Promise<Video | null> {
  const id = youtubeId(url);
  if (!id) return null;
  const cached = cache.get(id);
  if (cached && cached.expires > Date.now()) return cached.video;
  const watch = "https://www.youtube.com/watch?v=" + id;
  const get = (endpoint: string) =>
    fetch(endpoint, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      redirect: "error",
      headers: { "Accept-Language": "en" },
    });
  let video: Video | null = null;
  try {
    const res = await get(watch);
    if (res.ok) video = parseWatchPage(await res.text(), id);
  } catch {
    // Consent pages or changes to the player markup can leave only oEmbed available.
  }
  if (!video && !signal.aborted) {
    try {
      const res = await get(
        "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(watch),
      );
      if (!res.ok) return null;
      const data = embed.parse(await res.json());
      video = {
        title: data.title,
        channel: data.author_name,
        description: "",
        durationSeconds: undefined,
      };
    } catch {
      return null;
    }
  }
  if (video) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(id, { video, expires: Date.now() + 300_000 });
  }
  return video;
}
