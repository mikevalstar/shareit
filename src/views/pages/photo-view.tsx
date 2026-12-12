import type { FC } from "hono/jsx";
import { Expand, Grid2x2, Shrink } from "lucide-static";
import { ClipboardScript } from "@/components/clipboard-script";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  Icon,
  MapPinIcon,
} from "@/components/icons";
import { CopyLink } from "@/components/share-masthead";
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

const SIDE_LINK =
  "group absolute inset-y-0 group-data-[focus]/viewer:hidden flex w-1/3 items-center focus-visible:outline-none [&:focus-visible>span]:ring-2 [&:focus-visible>span]:ring-white";
const SIDE_CHIP =
  "rounded-full bg-black/40 p-2 text-white ring-1 ring-white/20 transition-colors group-hover:bg-primary sm:p-3";

export const PhotoView: FC<PhotoViewProps> = (p) => {
  const details = exifDetails(p.exif);
  const mp = ((p.width * p.height) / 1e6).toFixed(1);
  return (
    <Layout
      title={`${p.albumTitle} · ${p.index + 1}/${p.count}`}
      viewer
      authed={p.authed}
      og={p.og}
    >
      <div
        id="viewer"
        class="group/viewer fixed inset-0 z-30 flex flex-col bg-[#071122] text-white data-[focus]:bg-black [&_:focus-visible]:outline-white"
      >
        <header class="flex items-center gap-3 px-3 py-3 sm:gap-6 sm:px-6 sm:py-4 group-data-[focus]/viewer:hidden">
          <a
            href={p.albumUrl}
            aria-label={`Back to ${p.albumTitle}`}
            class="flex min-w-0 items-center gap-3 rounded-lg py-2 font-display text-lg leading-tight hover:text-blue-200 sm:text-2xl"
          >
            <Icon svg={Grid2x2} size={19} class="shrink-0" />
            <span class="truncate">{p.albumTitle}</span>
          </a>
          <span class="shrink-0 font-mono text-xs text-blue-100/80 tabular-nums sm:text-sm">
            {p.index + 1} / {p.count}
          </span>
          <div class="ml-auto flex items-center gap-2 sm:gap-3">
            <CopyLink url={p.og.url} compact dark />
            <a
              href={p.original}
              download={p.filename}
              title={`Download original · ${formatSize(p.size)}`}
              aria-label={`Download original · ${formatSize(p.size)}`}
              class="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full bg-white text-sm font-semibold text-text hover:bg-primary-light sm:w-auto sm:px-5"
            >
              <DownloadIcon size={18} />{" "}
              <span class="hidden sm:inline">Original · {formatSize(p.size)}</span>
            </a>
          </div>
        </header>

        <div class="relative min-h-0 flex-1">
          <img
            src={p.display}
            width={p.width}
            height={p.height}
            alt={`${p.albumTitle}, ${p.index + 1} of ${p.count}`}
            class="absolute inset-0 h-full w-full object-contain lg:px-20 group-data-[focus]/viewer:px-0"
          />
          <button
            type="button"
            aria-pressed="false"
            aria-label="Focus mode"
            title="Focus mode"
            class="absolute right-3 bottom-3 z-10 grid size-11 cursor-pointer place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 hover:bg-primary sm:right-5"
            onclick="this.setAttribute('aria-pressed',String(document.getElementById('viewer').toggleAttribute('data-focus')))"
          >
            <span class="flex group-data-[focus]/viewer:hidden">
              <Icon svg={Expand} size={18} />
            </span>
            <span class="hidden group-data-[focus]/viewer:flex">
              <Icon svg={Shrink} size={18} />
            </span>
          </button>
          {p.prev && (
            <a
              href={p.prev.page}
              rel="prev"
              aria-label="Previous photo"
              class={`${SIDE_LINK} left-0 justify-start pl-2 sm:pl-5`}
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
              class={`${SIDE_LINK} right-0 justify-end pr-2 sm:pr-5`}
            >
              <span class={SIDE_CHIP}>
                <ChevronRightIcon size={22} />
              </span>
            </a>
          )}
        </div>

        <footer class="max-h-[28dvh] overflow-auto px-4 py-4 text-xs text-blue-100/80 sm:px-6 sm:py-5 sm:text-sm group-data-[focus]/viewer:hidden">
          <dl class="flex flex-wrap items-baseline justify-center gap-x-7 gap-y-2">
            {details.camera && <Detail label="Camera" value={details.camera} strong />}
            {details.lens && <Detail label="Lens" value={details.lens} strong />}
            {details.exposure.length > 0 && (
              <Detail label="Exposure" value={details.exposure.join("  ·  ")} strong />
            )}
            {details.taken && <Detail label="Taken" value={details.taken} />}
            {p.exif.gps && (
              <div class="flex min-w-0 items-baseline gap-2 sm:flex-col sm:gap-1">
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

      <ClipboardScript />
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
                const viewer = document.getElementById('viewer');
                if (e.key === 'Escape' && viewer.hasAttribute('data-focus')) {
                  viewer.querySelector('button[aria-pressed]').click();
                  return;
                }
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
  <div class="flex min-w-0 items-baseline gap-2 sm:flex-col sm:gap-1">
    <dt class="text-[0.65rem] uppercase tracking-[0.14em] text-blue-200/75">{label}</dt>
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
