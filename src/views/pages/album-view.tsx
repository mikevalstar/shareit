import type { FC } from "hono/jsx";
import { GalleryHorizontal, Grid2x2, Maximize2 } from "lucide-static";
import { ClipboardScript } from "@/components/clipboard-script";
import { cls } from "@/components/cls";
import { DownloadIcon, Icon, PencilIcon } from "@/components/icons";
import { ShareMasthead } from "@/components/share-masthead";
import { formatSize } from "@/lib/format";
import { Layout, type OgMeta } from "@/views/layout";

export type GridPhoto = {
  id: string;
  width: number;
  height: number;
  page: string;
  thumb: string;
  display: string;
  original: string;
};

export type AlbumViewProps = {
  slug: string;
  title: string;
  descriptionHtml: string | null;
  photos: GridPhoto[];
  totalBytes: number;
  dateRange: string | null;
  admin: { id: string } | null;
  og: OgMeta;
};

/* The default justified rows preserve the original aspect ratio. The optional
   contact sheet uses square crops for scanning larger collections. */
const GRID =
  "flex flex-wrap gap-1.5 [--row:7rem] sm:gap-3 sm:[--row:12rem] lg:[--row:16rem] after:grow-[1000000] after:content-[''] data-[square]:grid data-[square]:grid-cols-3 data-[square]:after:hidden data-[square]:[&_a]:aspect-square data-[square]:[&_a]:max-w-none data-[square]:[&_img]:h-full";

export const AlbumView: FC<AlbumViewProps> = (p) => (
  <Layout title={p.title} authed={!!p.admin} active="albums" og={p.og} fullBleed>
    <div class="min-h-svh bg-[#fffbf5]">
      <ShareMasthead
        scene="coast"
        kicker="Photo album"
        title={p.title}
        url={p.og.url}
        authed={!!p.admin}
        actions={
          p.admin && (
            <a
              href={`/admin/albums/${p.admin.id}`}
              class="inline-flex items-center gap-2 rounded-full px-2 py-3 text-sm font-semibold hover:text-primary"
            >
              <PencilIcon /> Manage
            </a>
          )
        }
      >
        <p class="mt-2.5 font-medium text-text-muted">
          {p.photos.length} photo{p.photos.length === 1 ? "" : "s"}
          {p.dateRange && ` · ${p.dateRange}`}
          {p.totalBytes > 0 && <span class="sm:hidden"> · {formatSize(p.totalBytes)}</span>}
        </p>
      </ShareMasthead>
      <div class="mx-auto max-w-[1640px] px-3 pb-12 sm:px-8 lg:px-12">
        {p.descriptionHtml && (
          <div
            class={`mx-auto mt-8 max-w-2xl text-center text-lg leading-relaxed ${cls.prose}`}
            dangerouslySetInnerHTML={{ __html: p.descriptionHtml }}
          />
        )}
        {p.photos.length === 0 ? (
          <p class="py-16 text-center font-display text-xl text-text-muted">No photos here yet.</p>
        ) : p.photos.length === 1 && p.photos[0] ? (
          <div class="flex flex-col items-center gap-5 pt-6">
            <a
              href={p.photos[0].original}
              download
              class="inline-flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover"
            >
              <DownloadIcon size={18} /> Download original
              <span class="hidden sm:inline"> · {formatSize(p.totalBytes)}</span>
            </a>
            <a id={`p-${p.photos[0].id}`} href={p.photos[0].page}>
              <img
                src={p.photos[0].display}
                width={p.photos[0].width}
                height={p.photos[0].height}
                alt={p.title}
                class="h-auto max-h-[75svh] w-auto max-w-full rounded-xl"
              />
            </a>
          </div>
        ) : (
          <>
            <div class="flex flex-wrap items-center justify-between gap-3 py-5 sm:py-7">
              <fieldset
                aria-label="Gallery layout"
                id="gallery-layout"
                class="flex rounded-full border border-text/15 bg-white p-1"
              >
                {[
                  { label: "Original proportions", svg: GalleryHorizontal, square: false },
                  { label: "Square grid", svg: Grid2x2, square: true },
                ].map(({ label, svg, square }) => (
                  <button
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={!square}
                    class="grid size-10 cursor-pointer place-items-center rounded-full text-text-muted hover:text-primary aria-pressed:bg-text aria-pressed:text-white"
                    data-layout={square ? "square" : "original"}
                  >
                    <Icon svg={svg} size={18} />
                  </button>
                ))}
              </fieldset>
              <a
                href={`/a/${p.slug}/download.zip`}
                download
                class="inline-flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover"
              >
                <DownloadIcon size={18} /> Download all{" "}
                <span class="hidden sm:inline">· {formatSize(p.totalBytes)}</span>
              </a>
            </div>
            <div
              class={`${GRID} ${p.photos.length <= 3 ? "mx-auto max-w-5xl justify-center after:hidden [&_a]:max-w-[calc(var(--ratio)*65svh)]" : "sm:data-[square]:grid-cols-4 lg:data-[square]:grid-cols-5"}`}
              id="gallery"
            >
              {p.photos.map((ph, i) => {
                const r = (ph.width / ph.height).toFixed(4);
                return (
                  <a
                    id={`p-${ph.id}`}
                    href={ph.page}
                    class="group relative block min-w-0 overflow-hidden rounded-md bg-bg-sunken target:ring-2 target:ring-primary target:ring-offset-2 sm:rounded-xl"
                    style={`--ratio: ${r}; flex: ${r} 1 calc(${r} * var(--row))`}
                  >
                    <img
                      src={ph.thumb}
                      width={ph.width}
                      height={ph.height}
                      alt={`${i + 1} of ${p.photos.length}`}
                      loading={i < 12 ? "eager" : "lazy"}
                      decoding="async"
                      class="block h-auto w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.035]"
                    />
                    <span
                      aria-hidden="true"
                      class="absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/60 to-transparent p-3 pt-10 font-mono text-xs text-white opacity-0 transition-opacity group-focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      {String(i + 1).padStart(2, "0")} <Icon svg={Maximize2} />
                    </span>
                  </a>
                );
              })}
            </div>
            <script dangerouslySetInnerHTML={{ __html: galleryLayout }} />
          </>
        )}
      </div>
    </div>
    <ClipboardScript />
  </Layout>
);

// Keep the same layout when returning to a photo's anchor from the viewer.
const galleryLayout = `
  (() => {
    const gallery = document.getElementById("gallery");
    const buttons = document.querySelectorAll("#gallery-layout button");
    const key = "layout:" + location.pathname;
    function select(layout) {
      gallery.toggleAttribute("data-square", layout === "square");
      for (const button of buttons) {
        button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
      }
    }
    for (const button of buttons) {
      button.addEventListener("click", () => {
        select(button.dataset.layout);
        try { sessionStorage.setItem(key, button.dataset.layout); } catch {}
      });
    }
    try { select(sessionStorage.getItem(key) || "original"); } catch {}
  })();
`;
