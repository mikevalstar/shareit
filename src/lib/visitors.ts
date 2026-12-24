import { sql } from "drizzle-orm";
import { isbot } from "isbot";
import { z } from "zod";
import { db } from "@/db";
import type { shareKinds } from "./search";
import { networkKey } from "./track";

export const levels = ["city", "region", "country"] as const;
export const ranges = ["1", "7", "30", "90", "all"] as const;

/* Query string of /admin/visitors. Anything unrecognised falls back to the default view. */
export const visitorFilters = z.object({
  level: z.enum(levels).catch("city"),
  days: z.enum(ranges).catch("30"),
  /* "<search kind>:<resource id>", or empty for every share. */
  share: z.string().catch(""),
  bots: z.string().optional().transform(Boolean),
  mine: z.string().optional().transform(Boolean),
});
export type VisitorFilters = z.infer<typeof visitorFilters>;

type Row = {
  id: number;
  action: string;
  ip: string | null;
  userAgent: string | null;
  referer: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  at: number;
  kind: keyof typeof shareKinds | null;
  resource: string | null;
  slug: string | null;
  label: string | null;
};

export type Visit = Row & { bot: boolean; mine: boolean; network: string };

export type Place = {
  label: string;
  detail: string;
  views: number;
  /* Distinct networks, the closest thing to people without identifying anyone. */
  visitors: number;
  lastAt: number;
  country: string;
  /* In world.svg units. Null when no view here had coordinates. */
  position: { x: number; y: number } | null;
};

const countries = new Intl.DisplayNames("en", { type: "region" });
export const countryName = (code: string) => countries.of(code) ?? code;

/* Miller projection in the units and crop of public/world.svg. */
export const WORLD = { width: 100_000, height: 45_400, top: 78 };
const miller = (lat: number) =>
  1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180));
export function project(lat: number, lon: number) {
  const y = ((miller(WORLD.top) - miller(lat)) * WORLD.width) / (2 * Math.PI);
  return {
    x: Math.round(((lon + 180) / 360) * WORLD.width),
    y: Math.round(Math.min(WORLD.height, Math.max(0, y))),
  };
}

// The backfill and Cloudflare disagree on accents ("Montréal", "Montreal"). Count them together.
const fold = (name: string | null) =>
  (name ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function groupPlaces(visits: Visit[], level: VisitorFilters["level"]): Place[] {
  const groups = Map.groupBy(
    visits.filter((v) => v.country),
    (v) =>
      [
        v.country,
        level === "country" ? "" : fold(v.region),
        level === "city" ? fold(v.city) : "",
      ].join("|"),
  );
  return [...groups.values()]
    .map((group): Place => {
      const { country, region, city, at } = group[0]!;
      const nation = countryName(country!);
      const name = level === "city" ? city : level === "region" ? region : nation;
      const area = level === "city" && region !== name ? region : null;
      const located = group.filter((v) => v.lat !== null && v.lon !== null);
      const mean = (key: "lat" | "lon") =>
        located.reduce((sum, v) => sum + v[key]!, 0) / located.length;
      return {
        label: name ?? `Unknown ${level}`,
        detail: level === "country" ? "" : [area, nation].filter(Boolean).join(", "),
        views: group.length,
        visitors: new Set(group.flatMap((v) => v.network || [])).size,
        lastAt: at,
        country: country!,
        position: located.length ? project(mean("lat"), mean("lon")) : null,
      };
    })
    .sort((a, b) => b.views - a.views || b.lastAt - a.lastAt);
}

export async function loadVisitors(filters: VisitorFilters, currentIp: string | null, now: Date) {
  const since =
    filters.days === "all" ? 0 : Math.floor(now.getTime() / 1000) - Number(filters.days) * 86400;
  // Photo events count towards their album.
  const rows = await db.all<Row>(sql`
    SELECT e.id, e.action, e.ip, e.user_agent userAgent, e.referer, e.country, e.region, e.city,
      e.lat, e.lon, e.created_at at, s.kind, s.resource, s.slug, s.label
    FROM events e
    LEFT JOIN photos p ON e.kind = 'photo' AND p.id = e.resource_id
    LEFT JOIN search_items s ON s.resource = coalesce(p.album_id, e.resource_id)
      AND s.kind = CASE e.kind WHEN 'shortlink' THEN 'links' WHEN 'photo' THEN 'albums' ELSE e.kind || 's' END
    WHERE e.created_at >= ${since}
    ORDER BY e.created_at DESC, e.id DESC`);

  const me = currentIp && networkKey(currentIp);
  const networks = new Map<string, string>();
  const agents = new Map<string, boolean>();
  const visits = rows
    .filter((row) => !filters.share || `${row.kind}:${row.resource}` === filters.share)
    .map((row): Visit => {
      const ip = row.ip ?? "";
      const agent = row.userAgent ?? "";
      const network = networks.getOrInsertComputed(ip, networkKey);
      return {
        ...row,
        network,
        // Browsers always identify themselves, so a missing user agent is a script.
        bot: agents.getOrInsertComputed(agent, (ua) => !ua || isbot(ua)),
        mine: !!me && network === me,
      };
    });
  const shown = visits.filter((v) => (filters.bots || !v.bot) && (filters.mine || !v.mine));

  return {
    places: groupPlaces(shown, filters.level),
    recent: shown.slice(0, 50),
    totals: {
      views: shown.length,
      visitors: new Set(shown.flatMap((v) => v.network || [])).size,
      countries: new Set(shown.flatMap((v) => v.country ?? [])).size,
      unlocated: shown.filter((v) => !v.country).length,
      bots: visits.filter((v) => v.bot).length,
      mine: visits.filter((v) => v.mine).length,
    },
  };
}
