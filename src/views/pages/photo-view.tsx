import type { FC } from "hono/jsx";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  MapPinIcon,
  XIcon,
} from "@/components/icons";
import type { PhotoExif } from "@/db/schema";
import { formatSize } from "@/lib/format";
import { Layout, type OgMeta } from "@/views/layout";

export type PhotoViewProps = {
  albumTitle: string;
  albumUrl: string;
  index: number;
  count: number;
  filename: string;
  width: number;
  height: number;
  size: number;
  exif: PhotoExif;
  display: string;
  original: string;
  prev: { page: string; display: string } | null;
  next: { page: string; display: string } | null;
  authed: boolean;
  og: OgMeta;
};

const CHROME_BTN =
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white";

/* Big, mostly invisible tap targets over each side of the photo. */
const SIDE_LINK =
  "group absolute inset-y-0 flex w-1/3 items-center focus-visible:outline-none [&:focus-visible>span]:opacity-100";
const SIDE_CHIP =
  "rounded-full bg-black/45 p-2.5 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 motion-reduce:transition-none";

/* Full-bleed dark viewer laid over the normal page shell, so head/meta/fonts stay shared. */
export const PhotoView: FC<PhotoViewProps> = (p) => {
  const details = exifDetails(p.exif);
  const mp = ((p.width * p.height) / 1e6).toFixed(1);
  return (
    <Layout title={`${p.albumTitle} · ${p.index + 1}/${p.count}`} authed={p.authed} og={p.og}>
      <div class="fixed inset-0 z-[200] flex flex-col bg-[hsl(220_14%_7%)] text-white">
        <header class="flex items-center gap-2 px-3 py-2.5 sm:px-5">
          <a href={p.albumUrl} class={`${CHROME_BTN} min-w-0`}>
            <ChevronLeftIcon />
            <span class="truncate font-display text-lg">{p.albumTitle}</span>
          </a>
          <span class="shrink-0 font-mono text-xs text-white/55 tabular-nums">
            {p.index + 1} / {p.count}
          </span>
          <span class="flex-1" />
          <a
            href={p.original}
            download={p.filename}
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-(--color-text) hover:bg-[hsl(40_90%_78%)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <DownloadIcon /> <span class="hidden sm:inline">Original ·</span> {formatSize(p.size)}
          </a>
          <a href={p.albumUrl} class={CHROME_BTN} aria-label="Back to album" title="Back to album">
            <XIcon size={18} />
          </a>
        </header>

        <div class="relative min-h-0 flex-1">
          <img
            src={p.display}
            width={p.width}
            height={p.height}
            alt={`${p.albumTitle}, ${p.index + 1} of ${p.count}`}
            class="absolute inset-0 h-full w-full object-contain px-1 sm:px-4"
          />
          {p.prev && (
            <a
              href={p.prev.page}
              rel="prev"
              aria-label="Previous photo"
              class={`${SIDE_LINK} left-0 justify-start pl-3`}
            >
              <span class={SIDE_CHIP}>
                <ChevronLeftIcon size={22} />
              </span>
            </a>
          )}
          {p.next && (
            <a
              href={p.next.page}
              rel="next"
              aria-label="Next photo"
              class={`${SIDE_LINK} right-0 justify-end pr-3`}
            >
              <span class={SIDE_CHIP}>
                <ChevronRightIcon size={22} />
              </span>
            </a>
          )}
        </div>

        <footer class="border-t border-white/10 px-4 py-3 font-mono text-xs text-white/60 sm:px-6">
          <dl class="flex flex-wrap items-baseline gap-x-6 gap-y-1.5">
            {details.camera && <Detail label="Camera" value={details.camera} strong />}
            {details.lens && <Detail label="Lens" value={details.lens} strong />}
            {details.exposure.length > 0 && (
              <Detail label="Exposure" value={details.exposure.join("  ·  ")} strong />
            )}
            {details.taken && <Detail label="Taken" value={details.taken} />}
            {p.exif.gps && (
              <div class="flex items-baseline gap-2">
                <dt class="sr-only">Location</dt>
                <dd>
                  <a
                    class="inline-flex items-center gap-1 text-white/85 underline decoration-white/30 underline-offset-2 hover:text-white"
                    href={`https://www.openstreetmap.org/?mlat=${p.exif.gps.lat}&mlon=${p.exif.gps.lon}#map=15/${p.exif.gps.lat}/${p.exif.gps.lon}`}
                    target="_blank"
                    rel="noopener"
                  >
                    <MapPinIcon size={13} /> {formatGps(p.exif.gps)}
                  </a>
                </dd>
              </div>
            )}
            <Detail label="Size" value={`${p.width} × ${p.height} · ${mp} MP`} />
          </dl>
        </footer>
      </div>

      {p.next && <link rel="prefetch" href={p.next.page} />}
      <script
        dangerouslySetInnerHTML={{
          __html: `
            (() => {
              const prev = ${JSON.stringify(p.prev?.page ?? null)};
              const next = ${JSON.stringify(p.next?.page ?? null)};
              const album = ${JSON.stringify(p.albumUrl)};
              for (const src of ${JSON.stringify([p.next?.display, p.prev?.display].filter(Boolean))}) {
                new Image().src = src;
              }
              document.addEventListener('keydown', (e) => {
                if (e.metaKey || e.ctrlKey || e.altKey) return;
                if (e.key === 'ArrowLeft' && prev) location.href = prev;
                else if (e.key === 'ArrowRight' && next) location.href = next;
                else if (e.key === 'Escape') location.href = album;
              });
              let x0 = null, y0 = 0;
              addEventListener('touchstart', (e) => {
                if (e.touches.length !== 1) { x0 = null; return; }
                x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
              }, { passive: true });
              addEventListener('touchend', (e) => {
                if (x0 === null) return;
                const dx = e.changedTouches[0].clientX - x0;
                const dy = e.changedTouches[0].clientY - y0;
                x0 = null;
                if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
                if (dx < 0 && next) location.href = next;
                if (dx > 0 && prev) location.href = prev;
              });
            })();
          `,
        }}
      />
    </Layout>
  );
};

const Detail: FC<{ label: string; value: string; strong?: boolean }> = ({
  label,
  value,
  strong,
}) => (
  <div class="flex items-baseline gap-2">
    <dt class="text-[0.65rem] uppercase tracking-[0.14em] text-white/50">{label}</dt>
    <dd class={strong ? "text-white/90" : ""}>{value}</dd>
  </div>
);

/* "NIKON CORPORATION" + "NIKON Z5_2" → "NIKON Z5_2"; "Apple" + "iPhone 15" → "Apple iPhone 15". */
function cameraName(make?: string, model?: string) {
  if (!model) return make;
  const brand = make?.split(/\s+/)[0];
  if (!brand || model.toLowerCase().startsWith(brand.toLowerCase())) return model;
  return `${brand} ${model}`;
}

function shutter(t: number) {
  if (t >= 1) return `${Number(t.toFixed(1))}s`;
  return `1/${Math.round(1 / t)}s`;
}

export function exifDetails(e: PhotoExif) {
  const exposure: string[] = [];
  if (e.focalLength) {
    const eq =
      e.focalLength35 && Math.round(e.focalLength35) !== Math.round(e.focalLength)
        ? ` (${Math.round(e.focalLength35)}mm eq.)`
        : "";
    exposure.push(`${Number(e.focalLength.toFixed(1))}mm${eq}`);
  }
  if (e.fNumber) exposure.push(`ƒ/${Number(e.fNumber.toFixed(1))}`);
  if (e.exposureTime) exposure.push(shutter(e.exposureTime));
  if (e.iso) exposure.push(`ISO ${e.iso}`);
  if (e.exposureBias)
    exposure.push(`${e.exposureBias > 0 ? "+" : ""}${Number(e.exposureBias.toFixed(1))} EV`);
  return {
    camera: cameraName(e.make, e.model),
    lens: e.lens,
    exposure,
    taken: e.taken ? formatTaken(e.taken) : undefined,
  };
}

/* The camera's own wall clock, deliberately not converted to the viewer's zone. */
export function formatTaken(taken: string) {
  const d = new Date(`${taken}Z`);
  if (Number.isNaN(d.getTime())) return taken;
  return d.toLocaleString("en-US", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatGps({ lat, lon }: { lat: number; lon: number }) {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
}
