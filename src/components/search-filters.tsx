import type { FC } from "hono/jsx";
import { SlidersHorizontal } from "lucide-static";
import { filterPrefix, searchTokens } from "@/lib/search";
import { Button } from "./button";
import { cls } from "./cls";
import { IconButton } from "./icon-button";
import { Icon, XIcon } from "./icons";
import { Input } from "./input";
import { Label } from "./label";

export const SearchFilters: FC<{ all: boolean }> = ({ all }) => (
  <>
    <button
      type="button"
      aria-label="Search filters"
      title="Search filters"
      popovertarget="search-filters"
      class="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-border bg-bg-sunken/60 text-text-muted hover:text-primary"
    >
      <Icon svg={SlidersHorizontal} size={17} />
    </button>
    <form
      id="search-filters"
      popover="auto"
      role="dialog"
      aria-labelledby="filters-heading"
      class="fixed inset-0 m-auto max-h-[90dvh] w-[min(26rem,calc(100%_-_2rem))] overflow-y-auto rounded-3xl border border-border bg-white p-5 text-text shadow-xl backdrop:bg-text/35 backdrop:backdrop-blur-xs"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 id="filters-heading" class="font-display text-3xl tracking-tight">
          Search filters
        </h2>
        <IconButton
          type="button"
          popovertarget="search-filters"
          popovertargetaction="hide"
          aria-label="Close"
        >
          <XIcon size={18} />
        </IconButton>
      </div>
      <div class="grid grid-cols-2 gap-3">
        {all && (
          <div class="col-span-2">
            <Label for="filter-type">Share type</Label>
            <select id="filter-type" name="type" class={cls.input}>
              <option value="">All shares</option>
              {["Album", "File", "Image", "Link", "Plan", "Poll", "Site", "Snippet", "Video"].map(
                (type) => (
                  <option value={type.toLowerCase()}>{type}</option>
                ),
              )}
            </select>
          </div>
        )}
        <div class="col-span-2">
          <Label for="filter-tag">Tag</Label>
          <Input id="filter-tag" name="tag" placeholder="e.g. travel" maxlength="64" />
        </div>
        <div class="min-w-0">
          <Label for="filter-after">On or after</Label>
          <Input id="filter-after" name="after" type="date" />
        </div>
        <div class="min-w-0">
          <Label for="filter-before">Before</Label>
          <Input id="filter-before" name="before" type="date" />
        </div>
      </div>
      <p class="mt-3 text-xs text-text-muted">Dates use UTC. Plans use the last update date.</p>
      <div class="mt-5 flex items-center justify-between">
        <Button variant="ghost" type="reset">
          Clear filters
        </Button>
        <Button type="submit">Apply filters</Button>
      </div>
    </form>
    <script dangerouslySetInnerHTML={{ __html: FILTERS }} />
  </>
);

// Keep one editable, bookmarkable query, including any words typed before opening the dialog.
const FILTERS = String.raw`
(() => {
  const dialog = document.getElementById('search-filters');
  const input = dialog.closest('search').querySelector('input[name=q]');
  let words;
  dialog.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    dialog.reset();
    words = [];
    for (const token of input.value.match(${searchTokens}) || []) {
      const prefix = ${filterPrefix}.exec(token);
      const field = prefix && dialog.elements.namedItem(prefix[1].toLowerCase());
      if (!field || field.value) { words.push(token); continue; }
      field.value = token.slice(prefix[0].length).replaceAll('"','');
    }
  });
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    const query = [...words];
    for (const [key, raw] of new FormData(dialog)) {
      const value = raw.trim().replaceAll('"','');
      if (value) query.push(key + ':' + (/\s/.test(value) ? '"' + value + '"' : value));
    }
    input.value = query.join(' ');
    input.form.requestSubmit();
  });
})();
`;
