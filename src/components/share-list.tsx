import { ItemTagsButton, TagLabels } from "./item-tags";
import { createContext, useContext, type FC, type PropsWithChildren } from "hono/jsx";
import { formatNumber, timeAgo } from "@/lib/format";
import { Flight } from "./brand-mark";
import { EyeIcon } from "./icons";

import { tagsForRows, type TagLabel } from "@/lib/tags";

const ListTags = createContext(new Map<string, TagLabel[]>());

export const ShareList: FC<PropsWithChildren<{ rows?: { id: string }[] }>> = async ({
  children,
  rows = [],
}) => (
  <ListTags.Provider value={await tagsForRows(rows)}>
    <section class="rounded-2xl border border-border bg-white shadow-paper">{children}</section>
  </ListTags.Provider>
);

export const ShareListHead: FC<
  PropsWithChildren<{
    title: string;
    count: number;
    noun: string;
    matching?: string;
  }>
> = ({ title, count, noun, matching, children }) => (
  <div class="flex flex-wrap items-center justify-between gap-3 p-4 sm:flex-nowrap sm:px-6 sm:py-5">
    <h2 class="mr-auto flex shrink-0 items-center gap-3 text-xl font-bold tracking-[-.035em]">
      {title}
      <span class="rounded-full bg-muted-bg px-2.5 py-1 text-xs font-semibold tracking-normal text-text-muted">
        {formatNumber(count)}
        <span class="sr-only">
          {" "}
          {count === 1 ? noun : `${noun}s`}
          {matching && " matching"}
        </span>
      </span>
    </h2>
    {children}
  </div>
);

export const CreateBar: FC<PropsWithChildren> = ({ children }) => (
  <section class="mb-7 rounded-2xl border border-border bg-white p-4 shadow-paper sm:p-6">
    {children}
  </section>
);

export const EmptyState: FC<{ title: string; children: any }> = ({ title, children }) => (
  <div class="border-t border-border px-5 py-12 text-center text-sm text-text-muted sm:py-16">
    <span class="relative mb-3 inline-block h-14 w-32">
      <Flight class="inset-0 w-full" />
    </span>
    <p class="mb-1 font-display text-2xl tracking-tight text-text">{title}</p>
    <p>{children}</p>
  </div>
);

type ShareRowProps = {
  tags: { kind: string; id: string };
  badge: any;
  body: any;
  meta?: any;
  spark: any;
  views: any;
  time: any;
  actions: any;
  status?: string;
};

export const ShareRow: FC<ShareRowProps> = ({
  tags,
  badge,
  body,
  meta,
  spark,
  views,
  time,
  actions,
  status,
}) => (
  <div class="share-row grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3 hover:bg-bg-sunken/40 sm:gap-x-4 sm:px-6 sm:py-4 min-[56rem]:grid-cols-[auto_minmax(14rem,1fr)_minmax(0,auto)] lg:gap-x-7">
    {badge}
    <div class="min-w-0">
      {body}
      <TagLabels labels={useContext(ListTags).get(tags.kind + ":" + tags.id) ?? []} />
    </div>
    <div class="share-details col-span-full flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-[56rem]:col-auto sm:gap-x-4 lg:gap-x-7">
      <div class="share-stats flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-text-muted tabular-nums sm:justify-end lg:gap-x-7">
        {status && (
          <span class="rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-danger">
            {status}
          </span>
        )}
        {meta && <span>{meta}</span>}
        {spark && <span class="share-trend hidden lg:block">{spark}</span>}
        <span class="share-views inline-flex items-center gap-1.5 font-medium min-[56rem]:min-w-14 min-[56rem]:justify-end">
          {views}
        </span>
        <span class="share-time min-[56rem]:w-16 min-[56rem]:text-right">{time}</span>
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-1">
        <ItemTagsButton {...tags} />
        {actions}
      </div>
    </div>
  </div>
);

export const RowBody: FC<{
  href: string;
  title?: string;
  label: PropsWithChildren["children"];
  prefix: string;
  slug: string;
  slugSuffix?: string;
  sub?: any;
}> = ({ href, title, label, prefix, slug, slugSuffix, sub }) => (
  <a class="group block min-w-0 text-inherit" href={href} title={title}>
    <span class="block min-w-0 flex-1">
      <span class="block truncate text-base font-semibold leading-snug tracking-[-.015em] text-(--color-text) group-hover:text-(--color-primary)">
        {label}
      </span>
      {sub && (
        <span class="mt-0.5 line-clamp-2 text-sm leading-snug text-(--color-text-soft)">{sub}</span>
      )}
      <span class="mt-0.5 block truncate font-mono text-[12px] text-(--color-text-soft)">
        <span>{prefix}</span>
        {slug}
        {slugSuffix}
      </span>
    </span>
  </a>
);

export const RowViews: FC<{ count: number }> = ({ count }) => (
  <>
    <EyeIcon size={15} /> {formatNumber(count)}
    <span class="sr-only">{count === 1 ? "view" : "views"}</span>
  </>
);

export const RowTime: FC<{ date: Date; now: Date }> = ({ date, now }) => (
  <time dateTime={date.toISOString()} title={date.toLocaleString()}>
    {timeAgo(date, now)}
  </time>
);
