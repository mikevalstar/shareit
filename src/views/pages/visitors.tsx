import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { cls } from "@/components/cls";
import { KindBadge } from "@/components/kind-badge";
import { PageHero } from "@/components/page-hero";
import { Pill } from "@/components/pill";
import { EmptyState, RowTime } from "@/components/share-list";
import { formatNumber, publicUrl, timeAgo } from "@/lib/format";
import { shareKinds } from "@/lib/search";
import { staticUrl } from "@/lib/static-url";
import {
  countryName,
  levels,
  type loadVisitors,
  type Place,
  ranges,
  type Visit,
  type VisitorFilters,
} from "@/lib/visitors";
import { Layout } from "@/views/layout";

const WORLD = await staticUrl("world.svg");
const DAY = 86400;
const levelNames = { city: "City", region: "Region", country: "Country" };
const rangeNames = { "7": "7 days", "30": "30 days", "90": "90 days", all: "All time" };
const kindNames = {
  albums: "Albums",
  files: "Files",
  links: "Links",
  plans: "Plans",
  polls: "Polls",
  sites: "Sites",
  snippets: "Snippets",
};

const count = (n: number, noun: string) => `${formatNumber(n)} ${noun}${n === 1 ? "" : "s"}`;

function filterHref(filters: VisitorFilters) {
  const params = new URLSearchParams({ level: filters.level, days: filters.days });
  if (filters.share) params.set("share", filters.share);
  if (filters.bots) params.set("bots", "1");
  if (filters.mine) params.set("mine", "1");
  return `/admin/visitors?${params}`;
}

type Share = { kind: keyof typeof shareKinds; resource: string; label: string };

export const Visitors: FC<
  ReturnType<typeof loadVisitors> & { filters: VisitorFilters; shares: Share[]; now: Date }
> = ({ places, recent, totals, filters, shares, now }) => (
  <Layout title="Visitors" authed active="dashboard">
    <PageHero
      title="Visitors"
      lede={
        <>
          {count(totals.views, "view")} from {count(totals.visitors, "visitor")} in{" "}
          {totals.countries === 1 ? "1 country" : `${formatNumber(totals.countries)} countries`}
          {totals.unlocated > 0 && `, ${formatNumber(totals.unlocated)} without a location`}.
        </>
      }
    />

    <div class="mb-4 flex flex-wrap items-center gap-3">
      <Segment
        label="Date range"
        options={ranges.map((days) => ({
          text: rangeNames[days],
          href: filterHref({ ...filters, days }),
          current: days === filters.days,
        }))}
      />
      <Segment
        label="Group by"
        options={levels.map((level) => ({
          text: levelNames[level],
          href: filterHref({ ...filters, level }),
          current: level === filters.level,
        }))}
      />
      <form
        method="get"
        action="/admin/visitors"
        onchange="this.requestSubmit()"
        class="flex min-w-0 flex-[1_1_24rem] flex-wrap items-center gap-x-5 gap-y-1"
      >
        <input type="hidden" name="days" value={filters.days} />
        <input type="hidden" name="level" value={filters.level} />
        <select name="share" aria-label="Share" class={`${cls.input} sm:w-56!`}>
          <option value="">All shares</option>
          {[...Map.groupBy(shares, (s) => s.kind)].map(([kind, group]) => (
            <optgroup label={kindNames[kind]}>
              {group.map((s) => {
                const value = `${s.kind}:${s.resource}`;
                return (
                  <option value={value} selected={value === filters.share}>
                    {s.label}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
        <Toggle name="bots" checked={filters.bots} label="Bots" total={totals.bots} />
        <Toggle name="mine" checked={filters.mine} label="My network" total={totals.mine} />
        <noscript>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </noscript>
      </form>
    </div>

    <section
      aria-label="Map"
      class="mb-6 rounded-2xl border border-border bg-white p-3 shadow-paper sm:p-6"
    >
      <VisitorMap places={places} now={now} />
      <div class="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-xs text-text-soft">
        <span class="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2.5 rounded-full bg-accent-amber" /> Active in the last 24 hours
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2.5 rounded-full bg-primary" /> Earlier
          </span>
          <span>Bigger circles have more views</span>
        </span>
        <span>
          Locations are approximate. Older ones by{" "}
          <a class="underline underline-offset-2 hover:text-primary" href="https://db-ip.com">
            DB-IP
          </a>
        </span>
      </div>
    </section>

    {totals.views === 0 ? (
      <section class="overflow-hidden rounded-2xl border border-border bg-white shadow-paper">
        <EmptyState title="No visits to show">
          Try a longer date range, another share, or include bots and your own network.
        </EmptyState>
      </section>
    ) : (
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <PlaceList places={places} level={filters.level} now={now} />
        <RecentVisits visits={recent} now={now} />
      </div>
    )}
  </Layout>
);

const Segment: FC<{
  label: string;
  options: { text: string; href: string; current: boolean }[];
}> = ({ label, options }) => (
  <nav
    aria-label={label}
    class="flex shrink-0 rounded-xl border border-border bg-bg-sunken p-1 text-sm font-medium"
  >
    {options.map((option) => (
      <a
        href={option.href}
        aria-current={option.current ? "true" : undefined}
        class="rounded-lg px-3 py-2 whitespace-nowrap text-text-muted hover:text-primary aria-[current]:bg-white aria-[current]:text-primary aria-[current]:shadow-sm"
      >
        {option.text}
      </a>
    ))}
  </nav>
);

const Toggle: FC<{ name: string; label: string; checked: boolean; total: number }> = ({
  name,
  label,
  checked,
  total,
}) => (
  <label class="inline-flex cursor-pointer items-center gap-2 py-2 text-sm font-medium">
    <input type="checkbox" name={name} value="1" checked={checked} class="size-4 accent-primary" />
    {label}
    <span class="font-normal text-text-soft tabular-nums">
      {formatNumber(total)} {checked ? "included" : "hidden"}
    </span>
  </label>
);

/* The list beside the map carries the same numbers, so the markers stay out of the tab order. */
const VisitorMap: FC<{ places: Place[]; now: Date }> = ({ places, now }) => {
  const max = places[0]?.views ?? 1;
  return (
    <div
      class="relative"
      role="img"
      aria-label="Map of views by place. The same figures are listed below."
    >
      <img src={WORLD} alt="" width="1000" height="454" class="block h-auto w-full" />
      {places.map(({ position, ...place }) => {
        if (!position) return null;
        const size = 9 + 35 * Math.sqrt(place.views / max);
        const recent = now.getTime() / 1000 - place.lastAt < DAY;
        const tooltip =
          position.x < 20 ? "left-0" : position.x > 80 ? "right-0" : "left-1/2 -translate-x-1/2";
        return (
          <span
            class="group absolute -translate-1/2 before:absolute before:-inset-2 before:rounded-full hover:z-10"
            style={`left:${position.x.toFixed(2)}%;top:${position.y.toFixed(2)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px`}
          >
            <span
              class={`block size-full rounded-full border border-white opacity-75 max-sm:scale-60 group-hover:opacity-100 ${recent ? "bg-accent-amber" : "bg-primary"}`}
            />
            <span
              class={`pointer-events-none absolute bottom-[calc(100%+.4rem)] hidden w-max max-w-56 rounded-xl bg-text px-3 py-2 text-xs text-white shadow-lg group-hover:block ${tooltip}`}
            >
              <strong class="block text-sm">{count(place.views, "view")}</strong>
              {[place.label, place.detail].filter(Boolean).join(", ")}
              <span class="block text-white/75">
                {count(place.visitors, "visitor")} · {timeAgo(new Date(place.lastAt * 1000), now)}
              </span>
            </span>
          </span>
        );
      })}
    </div>
  );
};

const PlaceList: FC<{ places: Place[]; level: VisitorFilters["level"]; now: Date }> = ({
  places,
  level,
  now,
}) => (
  <section class="overflow-hidden rounded-2xl border border-border bg-white shadow-paper">
    <h2 class="px-4 py-4 text-xl font-bold tracking-[-.035em] sm:px-6 sm:py-5">
      {{ city: "Cities", region: "Regions", country: "Countries" }[level]}
    </h2>
    {places.length === 0 && (
      <p class="border-t border-border px-4 py-6 text-sm text-text-muted sm:px-6">
        None of these views have a location.
      </p>
    )}
    <ol class="max-h-[40rem] overflow-y-auto" tabindex={0} aria-label="Views by place">
      {places.map((place) => (
        <li class="flex items-center gap-4 border-t border-border px-4 py-3 sm:px-6">
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold">{place.label}</p>
            {place.detail && <p class="truncate text-sm text-text-soft">{place.detail}</p>}
          </div>
          <div class="text-right text-sm text-text-muted tabular-nums">
            <p class="font-semibold text-text">{count(place.views, "view")}</p>
            <p>
              <RowTime date={new Date(place.lastAt * 1000)} now={now} />
            </p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);

const RecentVisits: FC<{ visits: Visit[]; now: Date }> = ({ visits, now }) => (
  <section class="overflow-hidden rounded-2xl border border-border bg-white shadow-paper">
    <h2 class="px-4 py-4 text-xl font-bold tracking-[-.035em] sm:px-6 sm:py-5">Latest visits</h2>
    <ol class="max-h-[40rem] overflow-y-auto" tabindex={0} aria-label="Latest visits">
      {visits.map((visit) => {
        const kind = visit.kind && shareKinds[visit.kind];
        const place = [visit.city ?? visit.region, visit.country && countryName(visit.country)]
          .filter(Boolean)
          .join(", ");
        const from = visit.referer && URL.canParse(visit.referer) && new URL(visit.referer).host;
        return (
          <li class="flex items-center gap-3 border-t border-border px-4 py-3 sm:gap-4 sm:px-6">
            <KindBadge kind={kind ?? "shortlink"} />
            <div class="min-w-0 flex-1">
              <p class="truncate font-semibold">
                {kind && visit.slug ? (
                  <a class="hover:text-primary" href={publicUrl(kind, visit.slug)}>
                    {visit.label}
                  </a>
                ) : (
                  "Deleted share"
                )}
              </p>
              <p class="truncate text-sm text-text-soft">
                {place || "Unknown location"}
                {from && ` · via ${from}`}
              </p>
            </div>
            {visit.bot && <Pill variant="muted">Bot</Pill>}
            {visit.mine && <Pill>You</Pill>}
            <div class="shrink-0 text-right text-sm text-text-muted">
              <RowTime date={new Date(visit.at * 1000)} now={now} />
              <p class="font-mono text-xs text-text-soft max-sm:hidden">{visit.ip}</p>
            </div>
          </li>
        );
      })}
    </ol>
  </section>
);
