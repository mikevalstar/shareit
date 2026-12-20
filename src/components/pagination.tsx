import type { FC } from "hono/jsx";
import { filterPrefix, searchTokens } from "@/lib/search";
import { SearchFilters } from "./search-filters";
import { SearchIcon, XIcon } from "./icons";

export type PageMetaView = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  q: string;
  basePath: string;
  error?: string;
};

function pageHref(basePath: string, page: number, q: string): string {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (q) params.set("q", q);
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export const PanelSearch: FC<{ basePath: string; q: string; placeholder: string }> = ({
  basePath,
  q,
  placeholder,
}) => (
  <search class="min-w-0 max-sm:order-last max-sm:w-full">
    <div class="flex items-center justify-end gap-2">
      <form
        method="get"
        action={basePath}
        class="flex min-w-0 flex-1 items-center rounded-xl border border-border bg-bg-sunken/60 text-text-muted focus-within:border-primary focus-within:ring-3 focus-within:ring-primary-light sm:flex-initial sm:w-72"
      >
        <button
          type="submit"
          aria-label="Search"
          class="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg hover:text-primary"
        >
          <SearchIcon size={17} />
        </button>
        <input
          type="search"
          aria-label={placeholder}
          name="q"
          value={q}
          placeholder={placeholder}
          autocomplete="off"
          class="min-w-0 flex-1 bg-transparent py-2 pr-2 text-sm text-text outline-none placeholder:text-text-soft"
        />
        {q && (
          <a
            href={basePath}
            class="grid size-10 place-items-center rounded-lg hover:text-primary"
            aria-label="Clear search"
          >
            <XIcon size={16} />
          </a>
        )}
      </form>
      {basePath !== "/admin/inbox" && <SearchFilters all={basePath === "/admin"} />}
    </div>
    {basePath !== "/admin/inbox" && <ActiveFilters basePath={basePath} q={q} />}
  </search>
);

const ActiveFilters: FC<{ basePath: string; q: string }> = ({ basePath, q }) => {
  const tokens = q.match(searchTokens) ?? [];
  const filters = tokens.filter((token) => filterPrefix.test(token));
  if (!filters.length || filters.length > 32) return null;
  return (
    <div class="mt-2 flex w-full flex-wrap gap-1.5 sm:justify-end">
      {filters.map((token) => (
        <a
          href={pageHref(basePath, 1, tokens.filter((t) => t !== token).join(" "))}
          aria-label={`Remove ${token}`}
          class="inline-flex min-w-0 items-center gap-1 rounded-full bg-primary-light px-2.5 py-1 text-xs font-semibold text-primary hover:bg-muted-bg"
        >
          <span class="truncate">{token}</span>
          <XIcon size={12} />
        </a>
      ))}
    </div>
  );
};

const PAGE_LINK =
  "inline-flex min-w-8 items-center justify-center rounded-md border px-2.5 py-2 no-underline tabular-nums transition-colors";
const PAGE_LINK_HOVER = "border-border bg-white text-text hover:bg-bg-sunken";
const PAGE_LINK_ACTIVE = "bg-(--color-primary) border-(--color-primary) text-white";
const PAGE_LINK_DISABLED =
  "inline-flex min-w-8 items-center justify-center rounded-md border border-transparent bg-transparent px-2.5 py-1.5 text-(--color-text-soft) tabular-nums cursor-default";

export const Pagination: FC<{ meta: PageMetaView }> = ({ meta }) => {
  if (meta.totalPages <= 1) return null;
  const { page, totalPages, basePath, q, total, pageSize } = meta;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const window = pageWindow(page, totalPages);
  return (
    <nav
      class="flex flex-wrap items-center justify-between gap-3 border-t border-(--color-border) bg-[color-mix(in_srgb,var(--color-bg-sunken)_40%,transparent)] px-4 py-3.5 text-sm"
      aria-label="Pagination"
    >
      <span class="tabular-nums text-(--color-text-muted)">
        {start}–{end} of {total}
      </span>
      <div class="inline-flex flex-wrap items-center gap-1 max-sm:[&>*:not(:first-child,:last-child,[aria-current])]:hidden">
        <PageLink basePath={basePath} page={page - 1} q={q} disabled={page <= 1} label="‹ Prev" />
        {window.map((p) =>
          p === "…" ? (
            <span class="px-1 text-(--color-text-soft)">…</span>
          ) : (
            <PageLink basePath={basePath} page={p} q={q} active={p === page} label={String(p)} />
          ),
        )}
        <PageLink
          basePath={basePath}
          page={page + 1}
          q={q}
          disabled={page >= totalPages}
          label="Next ›"
        />
      </div>
    </nav>
  );
};

const PageLink: FC<{
  basePath: string;
  page: number;
  q: string;
  active?: boolean;
  disabled?: boolean;
  label: string;
}> = ({ basePath, page, q, active, disabled, label }) => {
  if (disabled) return <span class={PAGE_LINK_DISABLED}>{label}</span>;
  return (
    <a
      href={pageHref(basePath, page, q)}
      class={`${PAGE_LINK} ${active ? PAGE_LINK_ACTIVE : PAGE_LINK_HOVER}`}
      aria-current={active ? "page" : undefined}
    >
      {label}
    </a>
  );
};

function pageWindow(current: number, total: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  const add = (n: number | "…") => {
    if (out[out.length - 1] !== n) out.push(n);
  };
  const push = (n: number) => {
    if (n >= 1 && n <= total) add(n);
  };
  push(1);
  if (current - 2 > 2) add("…");
  for (let p = current - 1; p <= current + 1; p++) push(p);
  if (current + 2 < total - 1) add("…");
  push(total);
  return out;
}
