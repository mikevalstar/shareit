import type { FC } from "hono/jsx";
import { Globe, Minus, Plus, Scan } from "lucide-static";
import { count, timeAgo } from "@/lib/format";
import { staticUrl } from "@/lib/static-url";
import { type Place, type VisitorFilters, WORLD } from "@/lib/visitors";
import { Icon } from "./icons";

const MAP = await staticUrl("world.svg");
const SCRIPT = await staticUrl("visitor-map.js");
// Cloudflare reports some territories, such as Réunion, that have no shape of their own.
const shapes = new Set(
  (await Bun.file(new URL("../../public/world.svg", import.meta.url)).text())
    .matchAll(/<path id="([A-Z]{2})"/g)
    .map((match) => match[1]!),
);

const DAY = 86400;
/* How close "Zoom to visits" may go, in map units across. */
const closest = { city: 2500, region: 8000, country: 25_000 };
const controls = [
  ["in", "Zoom in", Plus],
  ["out", "Zoom out", Minus],
  ["fit", "Zoom to visits", Scan],
  ["world", "Whole world", Globe],
] as const;

/* The lists on the page carry the same figures, so shapes and circles stay out of the tab order. */
export const VisitorMap: FC<{ places: Place[]; level: VisitorFilters["level"]; now: Date }> = ({
  places,
  level,
  now,
}) => {
  const max = places[0]?.views ?? 1;
  const details = (place: Place) => ({
    "data-views": count(place.views, "view"),
    "data-place": [place.label, place.detail].filter(Boolean).join(", "),
    "data-meta": `${count(place.visitors, "visitor")} · ${timeAgo(new Date(place.lastAt * 1000), now)}`,
  });
  // One country usually dwarfs the rest, so shade by order of magnitude.
  const shade = (views: number) =>
    `color-mix(in oklab, var(--color-primary) ${Math.round(45 + (55 * Math.log1p(views)) / Math.log1p(max))}%, white)`;
  const lit = level === "country" ? places.filter((place) => shapes.has(place.country)) : [];
  const circles = places.filter((place) => !lit.includes(place));
  const points = places.flatMap(({ position, views }) =>
    position ? [[position.x, position.y, views]] : [],
  );

  return (
    <div
      id="visitor-map"
      class="relative"
      data-points={JSON.stringify(points)}
      data-closest={closest[level]}
    >
      <svg
        viewBox={`0 0 ${WORLD.width} ${WORLD.height}`}
        role="img"
        aria-label="Map of views by place. The same figures are listed below."
        class="block h-auto w-full rounded-lg select-none max-sm:[--marker:.6]"
      >
        <defs>
          <pattern
            id="map-dots"
            width="1"
            height="1"
            patternUnits="userSpaceOnUse"
            patternTransform="scale(400) translate(-.5 -.5)"
          >
            <circle cx=".5" cy=".5" r=".3" fill="white" />
          </pattern>
          <mask
            id="map-mask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={WORLD.width}
            height={WORLD.height}
          >
            <rect width={WORLD.width} height={WORLD.height} fill="url(#map-dots)" />
          </mask>
        </defs>
        <g mask="url(#map-mask)">
          <use href={`${MAP}#land`} fill="#bac5d6" />
          {lit.map((place) => (
            <use href={`${MAP}#${place.country}`} style={`fill:${shade(place.views)}`} />
          ))}
        </g>
        {lit.map((place) => (
          <use
            href={`${MAP}#${place.country}`}
            {...details(place)}
            pointer-events="all"
            stroke-width="1"
            stroke-opacity=".4"
            stroke-linejoin="round"
            class="fill-transparent hover:fill-primary/15"
            style={`stroke:${shade(place.views)}`}
          />
        ))}
        <use href={`${MAP}#lakes`} fill="white" pointer-events="none" />
        {circles.map((place) => {
          if (!place.position) return null;
          const size = 9 + 35 * Math.sqrt(place.views / max);
          const recent = now.getTime() / 1000 - place.lastAt < DAY;
          // A zero-length round stroke stays a circle of the same pixel size at any zoom.
          const dot = (extra: number, color: string) => (
            <path
              d={`M${place.position!.x} ${place.position!.y}h.01`}
              vector-effect="non-scaling-stroke"
              stroke-linecap="round"
              class={color}
              style={`stroke-width:calc(${(size + extra).toFixed(1)}px * var(--marker, 1))`}
            />
          );
          return (
            <g {...details(place)} class="opacity-80 hover:opacity-100">
              {dot(8, "stroke-transparent [pointer-events:stroke]")}
              {dot(2, "stroke-white")}
              {dot(0, recent && level !== "country" ? "stroke-accent-amber" : "stroke-primary")}
            </g>
          );
        })}
      </svg>
      <div
        role="group"
        aria-label="Map zoom"
        hidden
        class="bottom-0 left-0 w-max divide-x divide-border overflow-hidden rounded-xl border border-border bg-white shadow-paper not-[[hidden]]:flex max-sm:mt-3 sm:absolute"
      >
        {controls.map(([action, label, svg]) => (
          <button
            type="button"
            data-zoom={action}
            title={label}
            aria-label={label}
            class="grid size-10 cursor-pointer place-items-center text-text-muted hover:bg-primary-light hover:text-primary focus-visible:-outline-offset-3 disabled:pointer-events-none disabled:opacity-35 sm:size-9"
          >
            <Icon svg={svg} size={17} />
          </button>
        ))}
      </div>
      <div
        role="tooltip"
        hidden
        class="pointer-events-none absolute top-0 left-0 z-10 w-max max-w-56 rounded-xl bg-text px-3 py-2 text-xs text-white shadow-lg"
      >
        <strong class="block text-sm" />
        <span class="block" />
        <span class="block text-white/75" />
      </div>
      <script src={SCRIPT} />
    </div>
  );
};
