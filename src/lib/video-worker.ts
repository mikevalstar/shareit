import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { newId } from "./ids";
import { putFile, storedFile } from "./storage";
import { warmThumbnail } from "./thumbnail-cache";
import {
  checkVideoSpace,
  cleanupVideos,
  DiskFull,
  stagingDir,
  videoPath,
  type VideoJob,
} from "./videos";

const jobs = schema.videoJobs;
const run = promisify(execFile);
const inputFlags = [
  "-v",
  "error",
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  "mov,matroska,webm",
];
const ffmpeg = process.env.VIDEO_FFMPEG || "ffmpeg";
const device = "/dev/dri/renderD128";
const running = ["queued", "transcoding", "publishing"] as const;
const update = (id: string, values: Partial<VideoJob>) =>
  db
    .update(jobs)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(jobs.id, id))
    .run();

async function probe(path: string) {
  const { stdout } = await run(
    "ffprobe",
    [
      ...inputFlags,
      "-select_streams",
      "V:0",
      "-show_entries",
      "stream=width,height,color_transfer,codec_name:format=duration",
      "-of",
      "json",
      path,
    ],
    { timeout: 30000 },
  );
  const { streams, format } = JSON.parse(stdout);
  const stream = streams[0];
  const seconds = Number(format.duration);
  if (!stream?.width || !stream.height || !(seconds > 0) || !Number.isFinite(seconds))
    throw Error("Missing video stream");
  return {
    seconds,
    hdr: ["smpte2084", "arib-std-b67"].includes(stream.color_transfer),
    codec: stream.codec_name,
  };
}

async function filters(hdr: boolean) {
  // FFmpeg autorotates phone footage before applying the filters.
  const scale =
    "scale=w='min(iw,if(gt(iw,ih),1280,720))':h='min(ih,if(gt(iw,ih),720,1280))':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1";
  if (!hdr) return scale;
  const { stdout } = await run(ffmpeg, ["-hide_banner", "-filters"]);
  const tone = "tonemap=tonemap=hable:desat=2";
  // The Beelink has zimg. Newer minimal FFmpeg builds can use swscale.
  return stdout.includes("zscale")
    ? scale +
        ",zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709," +
        tone +
        ",zscale=t=bt709:m=bt709:r=tv"
    : scale +
        ":out_transfer=linear:out_primaries=bt709,format=gbrpf32le," +
        tone +
        ",scale=out_transfer=bt709:out_color_matrix=bt709:out_range=tv";
}

async function encode(
  id: string,
  source: string,
  output: string,
  seconds: number,
  filter: string,
  gpu: boolean,
) {
  const args = [
    "-nostdin",
    "-xerror",
    "-y",
    "-progress",
    "pipe:1",
    "-stats_period",
    "1",
    ...(gpu ? ["-vaapi_device", device] : []),
    ...inputFlags,
    "-threads",
    "3",
    "-i",
    source,
    "-map",
    "0:V:0",
    "-map",
    "0:a:0?",
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-vf",
    filter + (gpu ? ",format=nv12,hwupload" : ",format=yuv420p"),
    ...(gpu ? ["-c:v", "h264_vaapi"] : ["-c:v", "libx264", "-threads", "3", "-preset", "veryfast"]),
    ...(filter.includes("tonemap")
      ? ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
      : []),
    "-b:v",
    "2500k",
    "-maxrate",
    "3000k",
    "-bufsize",
    "6000k",
    "-fpsmax",
    "30",
    "-g",
    "60",
    "-c:a",
    "aac",
    "-ac",
    "2",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    output,
  ];
  const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "ignore"] });
  const done = new Promise<boolean>((resolve) => {
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  };
  process.once("exit", stop);
  const started = Date.now();
  let last = 0;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.startsWith("out_time_us=") || Date.now() - last < 2000) continue;
      const elapsed = Number(line.slice(12)) / 1000000;
      if (!(elapsed > 0)) continue;
      last = Date.now();
      await checkVideoSpace(64 * 1024 ** 2);
      await update(id, {
        progress: Math.min(99, Math.floor((100 * elapsed) / seconds)),
        eta: Math.max(0, Math.round(((last - started) / 1000) * (seconds / elapsed - 1))),
      });
    }
    return await done;
  } finally {
    process.off("exit", stop);
    stop();
  }
}

async function digest(blob: Blob) {
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of blob.stream()) hash.update(chunk);
  return hash.digest("hex");
}
async function publish(path: string, destination: string) {
  const local = Bun.file(path);
  await checkVideoSpace(process.env.STORAGE_BACKEND === "r2" ? 0 : local.size);
  await putFile(destination, local);
  const stored = storedFile(destination);
  if ((await digest(local)) !== (await digest(stored))) throw Error("Verification failed");
}

async function processVideo(id: string) {
  const dir = stagingDir(id);
  const source = join(dir, "source");
  // A process killed during encoding may leave an orphan writing its output.
  const output = join(dir, newId() + ".mp4");
  const poster = join(dir, "poster.jpg");
  let message = "Cannot read this video. Check that the file is playable and FFprobe is installed.";
  try {
    await update(id, { state: "transcoding", progress: 0, eta: null, error: null });
    const { seconds, hdr } = await probe(source);
    await checkVideoSpace(Math.ceil(seconds * 400000) + 64 * 1024 ** 2);
    message = "Encoding failed. Check the video format and FFmpeg installation, then retry.";
    const filter = await filters(hdr);
    const gpu = process.env.VIDEO_ENCODER !== "software" && existsSync(device);
    if (
      !(gpu && (await encode(id, source, output, seconds, filter, true))) &&
      !(await encode(id, source, output, seconds, filter, false))
    )
      throw Error();
    const result = await probe(output);
    if (result.codec !== "h264" || result.seconds + 1 < seconds * 0.99) throw Error();
    await run(
      ffmpeg,
      [
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-ss",
        String(Math.min(seconds / 4, 1)),
        "-i",
        output,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        poster,
      ],
      { timeout: 30000 },
    );
    if (!Bun.file(poster).size) throw Error();
    await update(id, { state: "publishing", progress: 100, eta: null });
    message = "Could not save and verify the video. Check storage and retry.";
    const path = videoPath(id, "video.mp4");
    await publish(poster, videoPath(id, "poster.jpg"));
    await publish(output, path);
    await db.batch([
      db
        .update(schema.files)
        .set({ storagePath: path, size: Bun.file(output).size })
        .where(eq(schema.files.id, id)),
      db.update(jobs).set({ state: "ready", updatedAt: new Date() }).where(eq(jobs.id, id)),
    ]);
  } catch (error) {
    await rm(output, { force: true }).catch(() => {});
    await update(id, {
      state: "failed",
      eta: null,
      error: error instanceof DiskFull ? error.message : message,
    });
    return;
  }
  warmThumbnail("file", id);
  await rm(dir, { force: true, recursive: true }).catch(() =>
    console.warn("Video cleanup deferred", id),
  );
}

// One worker on the upload host. A restart picks up unfinished encodes and
// publications from the private source; no inbound request owns a process.
let busy = false;
export async function drainVideos() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const queue = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(inArray(jobs.state, [...running]))
        .orderBy(jobs.createdAt);
      let next: string | undefined;
      for (const { id } of queue) {
        if (await Bun.file(join(stagingDir(id), "source")).exists()) {
          next = id;
          break;
        }
        if (process.env.SHAREIT_WORKTREE !== "1" || !process.env.TURSO_DB_URL)
          await update(id, {
            state: "abandoned",
            error: "Missing original. Upload this video again.",
          });
      }
      if (!next) return;
      await processVideo(next);
    }
  } finally {
    busy = false;
  }
}

export function wakeVideos() {
  if (process.env.NODE_ENV !== "test")
    void drainVideos().catch(() => console.warn("Video queue unavailable; will retry"));
}
export function startVideoWorker() {
  wakeVideos();
  setInterval(wakeVideos, 60000).unref();
  const clean = () => void cleanupVideos().catch(() => console.warn("Video cleanup failed"));
  clean();
  setInterval(clean, 6 * 3600000).unref();
}
