import type { FC } from "hono/jsx";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import { ArrowUpRightIcon, CopyIcon, PlusIcon, RotateIcon, TrashIcon } from "@/components/icons";
import { Kbd } from "@/components/kbd";
import { ShareThumbnail } from "@/components/share-thumbnail";
import { LinkButton } from "@/components/link-button";
import { PageHero } from "@/components/page-hero";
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
import { Layout } from "@/views/layout";

export type SnippetRow = {
  id: string;
  slug: string;
  title: string | null;
  fileCount: number;
  expiresAt: Date | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

export const Snippets: FC<{
  rows: SnippetRow[];
  now: Date;
  meta: PageMetaView;
}> = ({ rows, now, meta }) => (
  <Layout title="Snippets" authed active="snippets">
    <PageHero
      title="Snippets"
      lede="Share one or more files with syntax highlighting."
      cta={
        <LinkButton href="/admin/new/snippet">
          <PlusIcon /> New snippet
        </LinkButton>
      }
    />

    <ShareList rows={rows}>
      <ShareListHead title="Your snippets" count={meta.total} noun="snippet" matching={meta.q}>
        <PanelSearch basePath="/admin/snippets" q={meta.q} placeholder="Search snippets…" />
      </ShareListHead>

      {rows.map((r) => {
        const url = fullUrl("snippet", r.slug);
        const expired = !!(r.expiresAt && r.expiresAt <= now);
        return (
          <ShareRow
            tags={{ kind: "snippets", id: r.id }}
            status={expired ? "Expired" : undefined}
            badge={<ShareThumbnail kind="snippet" id={r.id} href={`/s/${r.slug}`} />}
            body={
              <RowBody
                href={`/s/${r.slug}`}
                title={r.title ?? r.slug}
                label={r.title ?? "Untitled snippet"}
                prefix="/s/"
                slug={r.slug}
              />
            }
            meta={`${r.fileCount} file${r.fileCount === 1 ? "" : "s"}`}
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
                <IconButton as="a" href={`/s/${r.slug}`} title="Open" aria-label="Open">
                  <ArrowUpRightIcon />
                </IconButton>
                <form method="post" action={`/admin/snippets/${r.id}/expire`}>
                  <IconButton
                    type="submit"
                    title={expired ? "Unexpire" : "Expire"}
                    aria-label={expired ? "Unexpire" : "Expire"}
                  >
                    {expired ? <RotateIcon /> : <TrashIcon />}
                  </IconButton>
                </form>
              </>
            }
          />
        );
      })}

      {rows.length === 0 && (
        <EmptyState title={meta.q ? "No matches" : "No snippets yet"}>
          {meta.q ? (
            (meta.error ?? "Try a different search term, or clear the filter.")
          ) : (
            <>
              Hit <Kbd>+ New snippet</Kbd> to paste your first one.
            </>
          )}
        </EmptyState>
      )}
      <Pagination meta={meta} />
    </ShareList>

    <ClipboardScript />
  </Layout>
);
