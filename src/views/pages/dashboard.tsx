import type { FC } from "hono/jsx";
import { LayoutGrid, List } from "lucide-static";
import { Flight } from "@/components/brand-mark";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  CopyIcon,
  Icon,
  PlusIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  XIcon,
} from "@/components/icons";
import { KindBadge } from "@/components/kind-badge";
import { ShareThumbnail } from "@/components/share-thumbnail";
import type { EventKind } from "@/lib/analytics";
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
import { formatNumber, publicUrl } from "@/lib/format";
import { staticUrl } from "@/lib/static-url";
import { Layout } from "@/views/layout";

type AdminListItem = {
  slug: string;
  label: string;
  kind: Exclude<EventKind, "photo">;
  id: string;
  video: boolean;
  image?: string | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

const LAKE = await staticUrl("lake.webp");

const shortcuts = [
  ["shortlink", "New link", "/admin/links", "links"],
  ["site", "Deploy site", "/admin/sites", "sites"],
  ["file", "Upload file", "/admin/files", "files"],
  ["snippet", "New snippet", "/admin/new/snippet", "snippets"],
  ["plan", "Publish a plan", "/admin/plans", "plans"],
  ["poll", "New poll", "/admin/new/poll", "polls"],
  ["video", "Upload video", "/admin/videos", "videos"],
  ["album", "New album", "/admin/new/album", "albums"],
] as const;

export const Dashboard: FC<{
  items: AdminListItem[];
  stats: {
    links: number;
    sites: number;
    files: number;
    videos: number;
    snippets: number;
    plans: number;
    polls: number;
    albums: number;
    events: number;
  };
  trend: { thisWeek: number; lastWeek: number };
  days30: number[];
  meta: PageMetaView;
}> = ({ items, stats, trend, days30, meta }) => {
  const delta = deltaPct(trend.thisWeek, trend.lastWeek);
  const now = new Date();
  const total = shortcuts.reduce((sum, [, , , key]) => sum + stats[key], 0);
  const max = Math.max(1, ...days30);
  const days = days30.map((count, i) => {
    const date = new Date(now.getTime() - (days30.length - 1 - i) * 86400000);
    return {
      count,
      label: date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
    };
  });
  return (
    <Layout title="Dashboard" authed active="dashboard">
      <div class="mb-6 grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-[1.6fr_1fr] xl:grid-cols-[1.85fr_1fr]">
        <header class="relative isolate overflow-hidden rounded-3xl bg-paper px-6 py-8 lg:px-10 lg:py-10">
          <img
            src={LAKE}
            alt=""
            class="absolute inset-0 -z-10 size-full object-cover object-right-bottom mask-l-from-30% mask-l-to-70% max-sm:mask-l-from-10% max-sm:mask-l-to-65%"
          />
          <Flight class="top-4 right-[14%] hidden w-[23%] lg:block" />
          <h1 class="font-display text-[clamp(2.6rem,5vw,4.25rem)] font-[470] leading-[1.05] tracking-[-.03em]">
            Your <em class="text-primary">shares</em>
          </h1>
          <p class="mt-2 text-sm font-medium text-text sm:text-base">
            {formatNumber(total)} {total === 1 ? "item" : "items"} · {formatNumber(stats.events)}{" "}
            total views
          </p>
          <Button class="mt-6" popovertarget="new-share">
            <PlusIcon size={18} /> New share
          </Button>
        </header>
        <section class="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-4 sm:flex sm:flex-col sm:items-stretch sm:justify-between rounded-3xl border border-border bg-white p-5 shadow-paper sm:p-7">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 sm:justify-between">
            <h2 class="text-sm max-sm:text-xs font-medium text-text-muted max-sm:w-full">
              <a
                class="underline decoration-border-hover underline-offset-4 hover:text-primary"
                href="/admin/visitors"
                title="See where views come from"
              >
                Views
              </a>{" "}
              · Last 7 days
            </h2>
            {delta !== 0 && trend.lastWeek > 0 && (
              <span
                class={`inline-flex max-sm:order-[-1] items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${delta > 0 ? "bg-emerald-50 text-success" : "bg-rose-50 text-danger"}`}
                title="Change from the previous 7 days"
              >
                {delta > 0 ? <TrendingUpIcon size={14} /> : <TrendingDownIcon size={14} />}{" "}
                {delta > 0 ? "+" : ""}
                {delta}%
              </span>
            )}
            <p class="max-sm:order-[-2] sm:w-full text-3xl sm:text-4xl font-semibold tracking-[-.04em] tabular-nums">
              {formatNumber(trend.thisWeek)}
            </p>
          </div>
          <div>
            <div
              class="flex h-12 items-end gap-0.5 sm:h-16 sm:gap-1"
              role="img"
              aria-label={`Daily views for the last 30 days: ${days30.join(", ")}`}
            >
              {days.map(({ count, label }, i) => (
                <span
                  class={`flex-1 rounded-sm hover:bg-text ${count === 0 ? "bg-border" : i >= days.length - 7 ? "bg-primary" : "bg-[#afc7fa]"}`}
                  style={`height:max(3px, ${(count / max) * 100}%)`}
                  title={`${label} · ${formatNumber(count)} ${count === 1 ? "view" : "views"}`}
                />
              ))}
            </div>
            <div class="mt-2 flex justify-center sm:justify-between text-xs text-text-soft">
              <span class="hidden sm:inline">{days[0]?.label}</span>
              <span>Last 30 days</span>
              <span class="hidden sm:inline">Today</span>
            </div>
          </div>
        </section>
      </div>

      <div
        popover="auto"
        id="new-share"
        role="dialog"
        aria-labelledby="new-share-title"
        class="fixed inset-0 m-auto max-h-[90dvh] w-[min(26rem,calc(100%_-_2rem))] overflow-y-auto rounded-3xl border border-border bg-white p-3 text-text shadow-xl backdrop:bg-text/35 backdrop:backdrop-blur-xs"
      >
        <div class="mb-2 flex items-center justify-between px-3 pt-2">
          <h2 class="font-display text-3xl tracking-tight" id="new-share-title">
            New share
          </h2>
          <IconButton
            type="button"
            popovertarget="new-share"
            popovertargetaction="hide"
            aria-label="Close"
          >
            <XIcon size={18} />
          </IconButton>
        </div>
        {shortcuts.map(([kind, label, href, key]) => (
          <a
            class="flex items-center gap-3 rounded-xl px-3 py-2 font-semibold hover:bg-bg-sunken hover:text-primary"
            href={href}
          >
            <KindBadge kind={kind} />
            {label}
            <span class="ml-auto text-sm font-normal text-text-muted">
              {formatNumber(stats[key])} shared
            </span>
          </a>
        ))}
      </div>

      <ShareList rows={items}>
        <ShareListHead
          title={meta.q ? "Search results" : "Recent shares"}
          count={meta.total}
          noun="item"
          matching={meta.q}
        >
          <PanelSearch basePath="/admin" q={meta.q} placeholder="Search all shares…" />
          <div
            id="view-switch"
            role="group"
            aria-label="Share layout"
            class="hidden shrink-0 rounded-xl border border-border bg-bg-sunken p-1"
          >
            {(
              [
                ["list", List],
                ["grid", LayoutGrid],
              ] as const
            ).map(([view, svg]) => (
              <button
                type="button"
                data-view={view}
                aria-controls="recent-shares"
                title={view === "list" ? "List view" : "Grid view"}
                aria-label={view === "list" ? "List view" : "Grid view"}
                class="grid h-8 w-9 cursor-pointer place-items-center rounded-lg text-text-muted hover:text-primary aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-sm"
              >
                <Icon svg={svg} size={17} />
              </button>
            ))}
          </div>
        </ShareListHead>

        <div id="recent-shares">
          <script dangerouslySetInnerHTML={{ __html: VIEW_SWITCH }} />
          {items.map((it) => {
            const kind = it.video ? "video" : it.kind;
            const url = fullUrl(kind, it.slug);
            return (
              <ShareRow
                tags={{ kind: it.kind === "shortlink" ? "links" : it.kind + "s", id: it.id }}
                badge={
                  <ShareThumbnail
                    kind={it.kind}
                    id={it.id}
                    href={publicUrl(kind, it.slug)}
                    image={it.image}
                  />
                }
                body={
                  <div class="share-caption min-w-0">
                    <div class="share-kind hidden items-center gap-1.5 text-xs font-semibold capitalize text-text-muted [&>span]:size-6 [&>span]:rounded-lg">
                      <KindBadge kind={kind} size={14} />
                      {kind === "shortlink" ? "link" : kind}
                    </div>
                    <RowBody
                      href={publicUrl(kind, it.slug)}
                      title={url}
                      label={it.label}
                      prefix={prefixFor(kind)}
                      slug={it.kind === "plan" ? `${it.slug}.html` : it.slug}
                    />
                  </div>
                }
                spark={it.spark.some(Boolean) ? <Sparkline values={it.spark} /> : null}
                views={<RowViews count={it.views} />}
                time={<RowTime date={it.createdAt} now={now} />}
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
                    <IconButton
                      as="a"
                      href={publicUrl(kind, it.slug)}
                      title="Open"
                      aria-label="Open"
                    >
                      <ArrowUpRightIcon />
                    </IconButton>
                  </>
                }
              />
            );
          })}
        </div>
        <div
          id="tag-preview"
          role="tooltip"
          hidden
          class="absolute z-40 w-max max-w-[min(18rem,calc(100vw-2rem))] py-2 text-xs text-white transition-[opacity,scale] duration-150 starting:scale-95 starting:opacity-0"
        >
          <div class="rounded-xl bg-text p-2 shadow-lg">
            <ul class="peer flex max-h-[30dvh] flex-wrap gap-1.5 overflow-y-auto overscroll-contain empty:hidden [&>li]:bg-white/12 [&>li]:py-1 [&>li]:text-white [&_svg]:text-blue-200" />
            <span class="hidden px-1 font-medium peer-empty:block">No tags yet</span>
          </div>
          <span class="absolute bottom-1 left-(--arrow) size-2.5 -translate-x-1/2 rotate-45 rounded-xs bg-text in-data-below:top-1" />
        </div>
        {items.length === 0 && (
          <EmptyState title={meta.q ? "No matches" : "Nothing here yet"}>
            {meta.q
              ? (meta.error ?? "Try a different search term, or clear the filter.")
              : "Choose “New share” to share your first link, file, or snippet."}
          </EmptyState>
        )}
        <Pagination meta={meta} />
      </ShareList>

      <ClipboardScript />
    </Layout>
  );
};

function deltaPct(current: number, prior: number): number {
  if (prior === 0 && current === 0) return 0;
  if (prior === 0) return 100;
  return Math.round(((current - prior) / prior) * 100);
}

function prefixFor(kind: string): string {
  if (kind === "shortlink") return "/";
  if (kind === "site") return "/sites/";
  if (kind === "video") return "/v/";
  if (kind === "file") return "/f/";
  if (kind === "plan") return "/p/";
  if (kind === "poll") return "/poll/";
  if (kind === "album") return "/a/";
  return "/s/";
}

const VIEW_SWITCH = `(() => {
  const panel = document.getElementById("recent-shares");
  const controls = document.getElementById("view-switch");
  const key = "shareit.dashboard.view";
  function show(view) {
    panel.classList.toggle("share-grid", view === "grid");
    for (const button of controls.children) {
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    }
  }
  let view = "list";
  try { if (localStorage.getItem(key) === "grid") view = "grid"; } catch {}
  show(view);
  controls.style.display = "flex";
  controls.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    show(button.dataset.view);
    try { localStorage.setItem(key, button.dataset.view); } catch {}
  });
})();`;
