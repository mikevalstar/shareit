import type { FC } from "hono/jsx";
import { cls } from "@/components/cls";
import { DownloadIcon, PencilIcon } from "@/components/icons";
import { PageHero } from "@/components/page-hero";
import { formatSize } from "@/lib/format";
import { Layout, type OgMeta } from "@/views/layout";

export type GridPhoto = { id: string; width: number; height: number; page: string; thumb: string };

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

/* Justified rows without JS: each tile grows in proportion to its aspect ratio, so every
   photo in a row ends up the same height. The ::after spacer soaks up the last row's slack. */
const GRID =
  "flex flex-wrap gap-1.5 [--row:7rem] sm:gap-2 sm:[--row:13rem] lg:[--row:17rem] after:grow-[1000000] after:content-['']";

export const AlbumView: FC<AlbumViewProps> = (p) => (
  <Layout title={p.title} authed={!!p.admin} active="albums" og={p.og}>
    <PageHero
      size="sm"
      eyebrow={`Album · ${p.photos.length} photo${p.photos.length === 1 ? "" : "s"}`}
      title={p.title}
      lede={p.dateRange ?? undefined}
      cta={
        p.photos.length > 0 || p.admin ? (
          <>
            {p.photos.length > 0 && (
              <a href={`/a/${p.slug}/download.zip`} download>
                <DownloadIcon /> Download all · {formatSize(p.totalBytes)}
              </a>
            )}
            {p.admin && (
              <a class="ghost" href={`/admin/albums/${p.admin.id}`}>
                <PencilIcon /> Manage
              </a>
            )}
          </>
        ) : undefined
      }
    />

    {p.descriptionHtml && (
      <div
        class={`mx-auto mb-10 max-w-2xl text-(--color-text) ${cls.prose}`}
        dangerouslySetInnerHTML={{ __html: p.descriptionHtml }}
      />
    )}

    {p.photos.length === 0 ? (
      <p class="py-16 text-center font-display text-xl text-(--color-text-muted)">
        No photos here yet.
      </p>
    ) : (
      <div class={GRID}>
        {p.photos.map((ph, i) => {
          const r = (ph.width / ph.height).toFixed(4);
          return (
            <a
              id={`p-${ph.id}`}
              href={ph.page}
              class="group block overflow-hidden rounded-md bg-(--color-bg-sunken) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-primary)"
              style={`flex: ${r} 1 calc(${r} * var(--row))`}
            >
              <img
                src={ph.thumb}
                width={ph.width}
                height={ph.height}
                alt={`${i + 1} of ${p.photos.length}`}
                loading={i < 12 ? "eager" : "lazy"}
                decoding="async"
                class="block h-auto w-full transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
              />
            </a>
          );
        })}
      </div>
    )}
  </Layout>
);
