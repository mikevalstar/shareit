import type { VideoJob } from "@/lib/videos";
import type { FC } from "hono/jsx";
import { version } from "video.js/package.json";
import type { schema } from "@/db";
import { fullUrl } from "@/lib/config";
import { formatSize } from "@/lib/format";
import { Layout } from "@/views/layout";

type Video = typeof schema.files.$inferSelect;
export const VideoPage: FC<{ video: Video; poster: boolean }> = ({ video, poster }) => (
  <Layout
    title={video.filename}
    og={{
      title: video.filename,
      url: fullUrl("video", video.slug),
    }}
  >
    <link rel="stylesheet" href={`/player/video-js.min.css?v=${version}`} />
    <article class="mx-auto max-w-5xl">
      <div
        id="video-frame"
        class="relative aspect-video max-h-[72svh] w-full overflow-hidden rounded-2xl bg-black shadow-paper"
      >
        {/* WebKit can resolve vjs-fill against the viewport in an aspect-ratio box. */}
        <div class="absolute inset-0">
          <video
            id="player"
            class="video-js vjs-big-play-centered vjs-fill"
            controls
            playsinline
            poster={poster ? `/v/${video.slug}/poster.jpg` : undefined}
            preload="metadata"
            src={`/v/${video.slug}/media`}
            aria-label={video.filename}
          />
        </div>
      </div>
      <div class="mt-6 flex flex-wrap items-center justify-between gap-2">
        <h1 class="font-display text-2xl sm:text-3xl">{video.filename}</h1>
        <span class="text-sm text-text-muted">{formatSize(video.size)}</span>
      </div>
      <p id="unsupported" hidden class="mt-3 text-sm">
        This browser couldn’t play the video. Try another browser or device.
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
        const frame = document.getElementById("video-frame");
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

export const ProcessingPage: FC<{ video: Video; job: VideoJob }> = ({ video, job }) => {
  const failed = job.state === "failed" || job.state === "abandoned";
  return (
    <Layout title={video.filename}>
      <section class="mx-auto max-w-xl rounded-3xl border border-border bg-white px-6 py-12 text-center shadow-paper sm:px-12">
        <p class="mb-3 text-sm font-semibold text-primary">{video.filename}</p>
        <h1 class="font-display text-3xl sm:text-4xl">
          {failed ? "Video unavailable" : "Preparing your video"}
        </h1>
        {failed ? (
          <p class="mt-4 text-text-muted">Please check back later or contact the sender.</p>
        ) : (
          <>
            <p class="mt-4 text-text-muted">
              The player will appear here as soon as the video is ready.
            </p>
            <progress
              id="processing"
              class="mt-7 h-2 w-full accent-primary"
              max="100"
              value={job.state === "transcoding" ? job.progress : undefined}
            />
            <p id="step" role="status" class="mt-2 text-sm font-semibold tabular-nums">
              {job.state === "queued"
                ? "Queued"
                : job.state === "publishing"
                  ? "Publishing…"
                  : `Processing · ${job.progress}%`}
            </p>
          </>
        )}
      </section>
      {job.state !== "abandoned" && (
        <script
          dangerouslySetInnerHTML={{
            __html: `
      const failed=${failed};
      async function check() {
        try {
          const response=await fetch(location.pathname+"/status");
          if(response.status===404) return location.reload();
          if(!response.ok) throw Error();
          const {state,progress}=await response.json();
          if(state==="ready" || state==="abandoned" || (state==="failed")!==failed) return location.reload();
          if(state==="transcoding"){
            document.getElementById("processing").value=progress;
            document.getElementById("step").textContent="Processing · "+progress+"%";
          } else if(state==="publishing"){
            document.getElementById("processing").removeAttribute("value");
            document.getElementById("step").textContent="Publishing…";
          }
        } catch {}
        setTimeout(check,failed?15000:3000);
      }
      setTimeout(check,3000);
    `,
          }}
        />
      )}
    </Layout>
  );
};
