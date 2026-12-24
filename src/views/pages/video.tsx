import type { FC } from "hono/jsx";
import { version } from "video.js/package.json";
import type { schema } from "@/db";
import { fullUrl } from "@/lib/config";
import { formatSize } from "@/lib/format";
import { Layout } from "@/views/layout";

export const VideoPage: FC<{ video: typeof schema.files.$inferSelect }> = ({ video }) => (
  <Layout
    title={video.filename}
    og={{
      title: video.filename,
      url: fullUrl("video", video.slug),
    }}
  >
    <link rel="stylesheet" href={`/player/video-js.min.css?v=${version}`} />
    <article class="mx-auto max-w-5xl">
      <div class="aspect-video max-h-[72svh] w-full overflow-hidden rounded-2xl bg-black shadow-paper">
        <video
          id="player"
          class="video-js vjs-big-play-centered vjs-fill"
          controls
          playsinline
          preload="metadata"
          src={`/v/${video.slug}/media`}
          aria-label={video.filename}
        />
      </div>
      <div class="mt-6 flex flex-wrap items-center justify-between gap-2">
        <h1 class="font-display text-2xl sm:text-3xl">{video.filename}</h1>
        <span class="text-sm text-text-muted">{formatSize(video.size)}</span>
      </div>
      <p id="unsupported" hidden class="mt-3 text-sm">
        This browser couldn’t play the original video. Try another browser or device.
      </p>
    </article>
    <script src={`/player/alt/video.core.min.js?v=${version}`}></script>
    <script
      dangerouslySetInnerHTML={{
        __html: `
      const player = videojs("player", {playbackRates:[0.5,1,1.5,2],responsive:true});
      const fit = () => {
        const width = player.videoWidth(), height = player.videoHeight();
        if (!width || !height) return;
        const frame = player.el().parentElement;
        frame.style.aspectRatio = width + "/" + height;
        frame.closest("article").style.width = "min(100%, max(24rem, " + (72 * width / height) + "svh))";
      };
      player.on("loadedmetadata", fit);
      fit();
      player.one("playing", () => fetch(location.pathname + "/play", {method:"POST",keepalive:true}).catch(() => {}));
      player.on("error", () => document.getElementById("unsupported").hidden = false);
    `,
      }}
    />
  </Layout>
);
