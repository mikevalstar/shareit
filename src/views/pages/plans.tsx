import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  RotateIcon,
  TrashIcon,
} from "@/components/icons";
import { Input } from "@/components/input";
import { KindBadge } from "@/components/kind-badge";
import { PageHero } from "@/components/page-hero";
import { type PageMetaView, Pagination, PanelSearch } from "@/components/pagination";
import {
  CreateBar,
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

export type PlanRow = {
  id: string;
  slug: string;
  title: string;
  size: number;
  createdAt: Date;
  updatedAt: Date;
  views: number;
  spark: number[];
};

export const Plans: FC<{
  rows: PlanRow[];
  uploadKey: string;
  maxBytes: number;
  now: Date;
  meta: PageMetaView;
}> = ({ rows, uploadKey, maxBytes, now, meta }) => (
  <Layout title="Plans" authed active="plans">
    <PageHero
      title="Plans"
      lede="Publish HTML from your shell and keep the same link as you make changes."
    />

    <CreateBar>
      <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div class="min-w-0">
          <div class="mb-1.5 text-sm font-semibold text-(--color-text)">Share key</div>
          <div class="flex items-center gap-2">
            <Input
              id="plan-upload-key"
              type="password"
              value={uploadKey}
              readonly
              autocomplete="off"
              spellcheck="false"
              class="min-w-0 font-mono"
              aria-label="Share key"
            />
            {/* Hidden by default so the page can be screenshotted without leaking the key. */}
            <IconButton
              type="button"
              class="group h-10 w-10 shrink-0"
              aria-pressed="false"
              title="Show or hide share key"
              aria-label="Show share key"
              onclick="const i=document.getElementById('plan-upload-key');const show=i.type==='password';i.type=show?'text':'password';this.setAttribute('aria-pressed',String(show))"
            >
              <span class="flex group-aria-pressed:hidden">
                <EyeIcon />
              </span>
              <span class="hidden group-aria-pressed:flex">
                <EyeOffIcon />
              </span>
            </IconButton>
            <IconButton
              type="button"
              class="copy-btn h-10 w-10 shrink-0"
              data-clipboard-text={uploadKey}
              title="Copy share key"
              aria-label="Copy share key"
            >
              <CopyIcon />
            </IconButton>
          </div>
          <p class="mt-2 text-[13px] text-(--color-text-soft)">
            Set <code class="font-mono text-code-inline-text">SHAREIT_KEY</code> in your agent’s
            environment. Send it in the{" "}
            <code class="font-mono text-code-inline-text">X-Share-Key</code> header for all sharing
            APIs. HTML plans up to {formatSize(maxBytes)}.{" "}
            <a class="text-primary underline underline-offset-2" href="/llms.txt">
              API guide
            </a>
          </p>
        </div>
        <form
          method="post"
          action="/admin/plans/key/regenerate"
          onsubmit="return confirm('Regenerate the share key? All API clients using the current key will stop working.')"
        >
          <Button type="submit" variant="ghost">
            <RotateIcon /> Regenerate
          </Button>
        </form>
      </div>
    </CreateBar>
    <ShareList>
      <ShareListHead title="Published plans" count={meta.total} noun="plan" matching={meta.q}>
        <PanelSearch basePath="/admin/plans" q={meta.q} placeholder="Search title or URL…" />
      </ShareListHead>

      {rows.map((row) => {
        const url = fullUrl("plan", row.slug);
        return (
          <ShareRow
            badge={<KindBadge kind="plan" />}
            body={
              <RowBody
                href={`/p/${row.slug}.html`}
                title={row.title}
                label={row.title}
                prefix="/p/"
                slug={`${row.slug}.html`}
              />
            }
            meta={formatSize(row.size)}
            spark={<Sparkline values={row.spark} />}
            views={<RowViews count={row.views} />}
            time={<RowTime date={row.updatedAt} now={now} />}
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
                <IconButton as="a" href={`/p/${row.slug}.html`} title="Open" aria-label="Open">
                  <ArrowUpRightIcon />
                </IconButton>
                <form
                  method="post"
                  action={`/admin/plans/${row.id}/delete`}
                  onsubmit={`return confirm(${JSON.stringify(`Delete “${row.title}” permanently? Its public URL will stop working.`)})`}
                >
                  <IconButton
                    type="submit"
                    class="text-(--color-danger) hover:!border-(--color-danger)"
                    title="Delete permanently"
                    aria-label={`Delete ${row.title} permanently`}
                  >
                    <TrashIcon />
                  </IconButton>
                </form>
              </>
            }
          />
        );
      })}

      {rows.length === 0 && (
        <EmptyState title={meta.q ? "No matches" : "No plans yet"}>
          {meta.q
            ? "Try a different search term, or clear the filter."
            : "Use the share key above to push your first HTML plan."}
        </EmptyState>
      )}
      <Pagination meta={meta} />
    </ShareList>
    <ClipboardScript />
  </Layout>
);
