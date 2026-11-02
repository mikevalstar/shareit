import type { FC } from "hono/jsx";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  CopyIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  RotateIcon,
} from "@/components/icons";
import { Kbd } from "@/components/kbd";
import { KindBadge } from "@/components/kind-badge";
import { HeroIt, PageHero } from "@/components/page-hero";
import { type PageMetaView, Pagination, PanelSearch } from "@/components/pagination";
import {
  EmptyState,
  RowBody,
  RowTime,
  RowViews,
  ShareList,
  ShareListHead,
  ShareRow,
} from "@/components/share-list";
import { Sparkline } from "@/components/sparkline";
import { fullUrl } from "@/lib/config";
import { formatSize } from "@/lib/format";
import { Layout } from "@/views/layout";

export type AlbumRow = {
  id: string;
  slug: string;
  title: string;
  photos: number;
  bytes: number;
  cover: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

export const Albums: FC<{ rows: AlbumRow[]; now: Date; meta: PageMetaView }> = ({
  rows,
  now,
  meta,
}) => (
  <Layout title="Albums" authed active="albums">
    <PageHero
      size="sm"
      eyebrow="Albums"
      title={
        <>
          Show the <HeroIt>good ones</HeroIt>
        </>
      }
      lede="Photo albums with full-size views and original downloads"
      cta={
        <a href="/admin/new/album">
          <PlusIcon /> New album
        </a>
      }
    >
      <PanelSearch basePath="/admin/albums" q={meta.q} placeholder="Search slug or title…" />
    </PageHero>

    <ShareList>
      <ShareListHead title="Your albums" count={meta.total} noun="album" matching={meta.q} />

      {rows.map((r) => {
        const url = fullUrl("album", r.slug);
        const expired = !!(r.expiresAt && r.expiresAt <= now);
        return (
          <ShareRow
            expired={expired}
            wideActions
            badge={<KindBadge kind="album" />}
            body={
              <RowBody
                href={`/admin/albums/${r.id}`}
                title={r.title}
                label={r.title}
                prefix="/a/"
                slug={r.slug}
                slugSuffix={expired ? " · expired" : undefined}
                thumb={r.cover}
              />
            }
            meta={
              <>
                {r.photos} photo{r.photos === 1 ? "" : "s"}
                <small class="block text-[0.7rem] text-(--color-text-soft)">
                  {formatSize(r.bytes)}
                </small>
              </>
            }
            spark={<Sparkline values={r.spark} />}
            views={<RowViews count={r.views} />}
            time={<RowTime date={r.createdAt} now={now} />}
            actions={
              <>
                <IconButton
                  type="button"
                  class="copy-btn"
                  data-clipboard-text={url}
                  title="Copy full URL"
                  aria-label="Copy full URL"
                >
                  <CopyIcon />
                </IconButton>
                <IconButton as="a" href={`/a/${r.slug}`} title="Open" aria-label="Open">
                  <ArrowUpRightIcon />
                </IconButton>
                <IconButton
                  as="a"
                  href={`/admin/albums/${r.id}`}
                  title="Manage photos"
                  aria-label="Manage photos"
                >
                  <PencilIcon />
                </IconButton>
                <form method="post" action={`/admin/albums/${r.id}/expire`}>
                  <IconButton
                    type="submit"
                    title={expired ? "Restore" : "Expire now"}
                    aria-label={expired ? "Restore" : "Expire now"}
                  >
                    {expired ? <RotateIcon /> : <LockIcon />}
                  </IconButton>
                </form>
              </>
            }
          />
        );
      })}

      {rows.length === 0 && (
        <EmptyState title={meta.q ? "No matches" : "No albums yet"}>
          {meta.q ? (
            "Try a different search term, or clear the filter."
          ) : (
            <>
              Hit <Kbd>+ New album</Kbd>, then drop a folder of photos on it.
            </>
          )}
        </EmptyState>
      )}
      <Pagination meta={meta} />
    </ShareList>

    <ClipboardScript />
  </Layout>
);
