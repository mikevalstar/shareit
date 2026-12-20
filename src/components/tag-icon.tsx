import * as lucide from "lucide-static";
import keywords from "lucide-static/tags.json";
import { Icon } from "./icons";

// Aliases share the same canonical class in Lucide's SVG markup.
const icons = new Map<string, string>();
for (const svg of Object.values(lucide)) {
  if (typeof svg !== "string") continue;
  const name = svg.match(/class="lucide lucide-([a-z0-9-]+)"/)?.[1];
  if (name) icons.set(name, svg.replaceAll("\n", " "));
}
export function validIcon(name: unknown) {
  return name === undefined || name === "" || (typeof name === "string" && icons.has(name));
}
export function TagIcon({
  name,
  color,
  size = 14,
}: {
  name?: string | null;
  color?: string;
  size?: number;
}) {
  return (
    <span
      class="inline-flex shrink-0 align-[-2px]"
      style={{ color }}
      data-icon-name={name || "tag"}
    >
      <Icon svg={icons.get(name || "tag") ?? lucide.Tag} size={size} />
    </span>
  );
}
const featured = [
  "tag",
  "folder",
  "heart",
  "star",
  "bookmark",
  "camera",
  "mountain",
  "coffee",
  "code",
  "blocks",
  "server",
  "bot",
  "palette",
  "clipboard-list",
  "eighth-notes",
  "book-open",
  "briefcase",
  "globe",
  "plane",
  "bike",
  "car",
  "house",
  "trees",
  "flower",
  "dog",
  "cat",
  "sun",
  "moon",
  "cloud",
  "zap",
  "flame",
  "rocket",
  "gift",
  "gamepad-2",
  "film",
  "headphones",
];
const names = [...new Set([...featured, ...Array.from(icons.keys()).sort()])].filter((n) =>
  icons.has(n),
);
export function IconChoices({ query, page }: { query: string; page: number }) {
  const q = query.toLowerCase().trim().replaceAll(" ", "-");
  const matches = q
    ? names
        .filter(
          (n) =>
            n.includes(q) || keywords[n as keyof typeof keywords]?.some((word) => word.includes(q)),
        )
        .sort((a, b) => Number(b.includes(q)) - Number(a.includes(q)))
    : names;
  const start = page * 36;
  return (
    <>
      <div class="grid grid-cols-6 gap-1">
        {matches.slice(start, start + 36).map((name) => (
          <button
            type="button"
            class="grid min-h-10 cursor-pointer place-items-center rounded-lg hover:bg-primary-light hover:text-primary aria-pressed:bg-primary-light aria-pressed:text-primary"
            data-choice={name}
            title={name}
            aria-label={name}
          >
            <TagIcon name={name} size={20} />
          </button>
        ))}
      </div>
      {matches.length ? (
        <div class="mt-3 flex items-center justify-between text-sm text-text-muted">
          <button
            class="cursor-pointer text-primary disabled:opacity-40"
            disabled={!page}
            data-page={page - 1}
          >
            Previous
          </button>
          {start + 1}–{Math.min(start + 36, matches.length)} of {matches.length}
          <button
            class="cursor-pointer text-primary disabled:opacity-40"
            disabled={start + 36 >= matches.length}
            data-page={page + 1}
          >
            Next
          </button>
        </div>
      ) : (
        <p class="py-6 text-center text-sm text-text-muted">No icons found. Try another keyword.</p>
      )}
    </>
  );
}
