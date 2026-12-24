import { ChevronDown, FolderPlus, Pencil, Plus, Star, X } from "lucide-static";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { cls } from "@/components/cls";
import { TagIcon } from "@/components/tag-icon";
import { Icon } from "@/components/icons";
import { IconButton } from "@/components/icon-button";
import { Input } from "@/components/input";
import { PageHero } from "@/components/page-hero";
import { publicUrl } from "@/lib/format";
import { staticUrl } from "@/lib/static-url";
import type { groups, library, Resource } from "@/lib/tags";

const script = await staticUrl("tag-manager.js");
type Library = {
  all: Awaited<ReturnType<typeof library>>;
  sections: Awaited<ReturnType<typeof groups>>;
};
const other = { icon: "tag", id: 0, name: "Uncategorized", color: "#64748b", position: 0 };
const dialogClass =
  "m-auto w-[min(92vw,26rem)] rounded-2xl bg-white p-5 sm:p-6 text-text shadow-paper backdrop:bg-black/40";
const field = "flex min-w-0 flex-col gap-1.5 text-sm font-semibold";
const actions = "flex flex-wrap gap-2 border-t border-border pt-4 max-sm:[&>button]:px-3";
const link = "text-sm font-semibold text-primary hover:underline";
function Header({ title }: { title: string }) {
  return (
    <div class="flex items-center justify-between">
      <h2 class="text-xl font-semibold">{title}</h2>
      <IconButton type="button" data-close aria-label="Close">
        <Icon svg={X} />
      </IconButton>
    </div>
  );
}
function IconField() {
  return (
    <div class={field}>
      <input type="hidden" name="icon" />
      <span>Icon</span>
      <button
        type="button"
        data-choose
        class={cls.input + " flex items-center gap-2 cursor-pointer"}
      >
        <span data-preview class="flex" />
        <span data-caption />
        <span class="ml-auto font-semibold text-primary">Change</span>
      </button>
    </div>
  );
}
export function TagManager({
  all,
  sections,
  selected,
  counts,
  query,
}: Library & { counts: Map<number, number>; selected?: Library["all"][number]; query: string }) {
  const favorites = all.filter((t) => t.favorite);
  const options = [other, ...sections].map((g) => <option value={g.id}>{g.name}</option>);
  return (
    <div id="tag-manager">
      <PageHero
        title="Tags"
        lede={`${all.length} tags across ${sections.length} groups · Private to you`}
        cta={
          <>
            <Button variant="ghost" data-group="">
              <Icon svg={FolderPlus} />
              New group
            </Button>
            <Button data-new>
              <Icon svg={Plus} />
              New tag
            </Button>
          </>
        }
      />
      <div class="mb-5 grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_auto_auto]">
        <Input
          type="search"
          id="find-tags"
          class="col-span-2 sm:col-span-1"
          value={query}
          placeholder="Search tags and groups…"
          aria-label="Search tags and groups"
        />
        <Button variant="ghost" id="select-tags">
          Select
        </Button>
        <Button variant="ghost" id="collapse">
          Collapse
        </Button>
      </div>
      <section
        id="favorites"
        class="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3"
      >
        <strong class="mr-2 inline-flex items-center gap-2 text-sm">
          <Icon svg={Star} class="text-amber-600 [&_svg]:fill-current" />
          Favorites
        </strong>
        {favorites.length ? (
          favorites.map((t) => (
            <button
              data-edit={t.name}
              class="cursor-pointer rounded-full bg-white px-3 py-1 text-sm font-medium break-all shadow-sm hover:text-primary"
            >
              <TagIcon name={t.resolvedIcon} /> {t.name}
            </button>
          ))
        ) : (
          <span class="text-sm text-text-muted">
            Star a tag to keep it handy here and in the picker.
          </span>
        )}
      </section>
      <div class="space-y-3">
        {[...sections, other].map((g) => {
          const tags = all.filter((t) => (t.groupId ?? 0) === g.id);
          return (
            <Card class="relative">
              <details open data-section={g.id} data-name={g.name} class="group">
                <summary class="flex cursor-pointer list-none items-center gap-2 py-4 pl-4 pr-32 sm:gap-3 sm:pl-5">
                  <Icon
                    svg={ChevronDown}
                    class="shrink-0 text-text-muted group-not-open:-rotate-90"
                  />
                  <TagIcon name={g.icon} color={g.color} size={21} />
                  <strong class="wrap-anywhere">{g.name}</strong>
                  <span class="text-sm text-text-muted">{tags.length}</span>
                </summary>
                <div class="flex flex-wrap gap-2 px-4 pb-5 sm:px-5">
                  {!tags.length && (
                    <p class="text-sm text-text-muted">
                      Drop tags here or use Select to move them.
                    </p>
                  )}
                  {tags.map((t) => (
                    <div
                      draggable="true"
                      data-tag={t.name}
                      data-custom={t.icon ?? ""}
                      class="flex max-w-full items-center rounded-xl border border-border bg-bg hover:border-primary/60 has-checked:border-primary has-checked:bg-primary-light"
                    >
                      <input
                        hidden
                        class="ml-3 size-4 accent-primary"
                        aria-label={`Select ${t.name}`}
                        type="checkbox"
                        form="move-tags"
                        name="tags[]"
                        value={t.name}
                      />
                      <button
                        data-edit={t.name}
                        class="cursor-pointer py-2 pl-3 text-left text-sm font-medium break-all hover:text-primary"
                      >
                        <TagIcon name={t.resolvedIcon} color={g.color} /> {t.name} · {t.uses}
                      </button>
                      <button
                        data-star={t.name}
                        aria-label={`Favorite ${t.name}`}
                        aria-pressed={t.favorite ? "true" : "false"}
                        class="grid size-9 shrink-0 cursor-pointer place-items-center text-text-soft hover:text-amber-600 aria-pressed:text-amber-600 aria-pressed:[&_svg]:fill-current"
                      >
                        <Icon svg={Star} size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </details>
              <div class="absolute top-3 right-2 flex items-center gap-1">
                <a class={link} href={`?items=&group=${g.id}`}>
                  {counts.get(g.id) ?? 0} {counts.get(g.id) === 1 ? "item" : "items"} →
                </a>
                {g.id !== 0 && (
                  <IconButton
                    data-group={g.id}
                    data-color={g.color}
                    data-name={g.name}
                    aria-label={`Edit ${g.name}`}
                  >
                    <Icon svg={Pencil} />
                  </IconButton>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <p hidden id="no-tags" class="py-6 text-center text-text-muted">
        No tags or groups match your search.
      </p>
      <form
        hidden
        method="post"
        action="/admin/tags"
        id="move-tags"
        class="sticky bottom-3 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-white p-3 shadow-lg"
      >
        <input type="hidden" name="action" value="move" />
        <strong class="px-2 text-sm" id="count">
          0 selected
        </strong>
        <label class="min-w-0 flex-1 basis-36">
          <select class={cls.input} name="groupId" aria-label="Destination group">
            {options}
          </select>
        </label>
        <Button type="submit" disabled>
          Move
        </Button>
      </form>
      <dialog id="edit-tag" class={dialogClass} data-selected={selected?.name}>
        <form method="post" action="/admin/tags" class="flex flex-col gap-4">
          <Header title="Edit tag" />
          <input type="hidden" name="tag" />
          <label class={field}>
            Tag name
            <Input name="name" required maxlength="64" list="existing-tags" />
          </label>
          <datalist id="existing-tags">
            {all.map((t) => (
              <option value={t.name} />
            ))}
          </datalist>
          <label class={field}>
            Group
            <select class={cls.input} name="groupId">
              {options}
            </select>
          </label>
          <IconField />
          <a id="tag-items" class={link + " self-start"}>
            View tagged items →
          </a>
          <div class={actions}>
            <Button type="submit" name="action" value="save">
              Save
            </Button>
            <Button
              type="submit"
              variant="ghost"
              name="action"
              value="merge"
              title="Enter an existing tag name to merge into it"
            >
              Merge
            </Button>
            <Button type="submit" variant="danger" name="action" value="delete" formnovalidate>
              Delete
            </Button>
          </div>
        </form>
      </dialog>
      <dialog id="edit-group" class={dialogClass}>
        <form method="post" action="/admin/tags/groups" class="flex flex-col gap-4">
          <Header title="Edit group" />
          <input type="hidden" name="id" />
          <label class={field}>
            Group name
            <Input name="name" required maxlength="64" />
          </label>
          <IconField />
          <div class="flex gap-4">
            <label class={field + " w-16"}>
              Color
              <Input type="color" name="color" class="cursor-pointer p-1!" />
            </label>
            <label class={field + " flex-1"}>
              Position
              <select class={cls.input} name="position">
                {[...sections, other].map((_, i) => (
                  <option value={i}>{i + 1}</option>
                ))}
              </select>
            </label>
          </div>
          <div class={actions}>
            <Button type="submit" name="action" value="save">
              Save group
            </Button>
            <Button type="submit" name="action" value="delete" variant="danger" formnovalidate>
              Delete group
            </Button>
          </div>
        </form>
      </dialog>
      <template id="folder-icon">
        <TagIcon name="folder" size={20} />
      </template>
      <dialog id="icon-dialog" aria-label="Choose icon" class={dialogClass}>
        <Header title="Choose icon" />
        <Input
          id="icon-search"
          class="my-3"
          type="search"
          placeholder="Search Lucide icons…"
          aria-label="Search Lucide icons"
        />
        <Button id="inherit" variant="ghost" full class="mb-3">
          Use group icon
        </Button>
        <div id="icon-results" aria-live="polite" />
      </dialog>
      <script defer src={script} />
    </div>
  );
}

export function TagPicker({ all, sections }: Library) {
  const quick = all.filter((t) => !t.favorite && t.uses).slice(0, 6);
  return (
    <form class="mb-3 max-h-[35vh] space-y-3 overflow-y-auto border-t border-border pt-3">
      <input type="hidden" name="action" value="add" />
      {[
        { name: "★ Favorites", tags: all.filter((t) => t.favorite) },
        { name: "Frequently used", tags: quick },
        ...[...sections, other].map((g) => ({
          ...g,
          tags: all.filter((t) => (t.groupId ?? 0) === g.id),
        })),
      ]
        .filter((g) => g.tags.length)
        .map((g) => (
          <section data-picker={g.name}>
            <h3 class="mb-1 flex items-center gap-2 text-xs font-semibold text-text-muted">
              {"color" in g && <TagIcon name={g.icon} color={g.color} />}
              {g.name}
            </h3>
            <div class="flex flex-wrap gap-1">
              {g.tags.map((t) => (
                <button
                  name="name"
                  value={t.name}
                  class="cursor-pointer rounded-lg bg-muted-bg px-2.5 py-2 text-sm break-all hover:bg-primary-light hover:text-primary"
                >
                  <TagIcon name={t.resolvedIcon} /> {t.name}
                </button>
              ))}
            </div>
          </section>
        ))}
    </form>
  );
}

export function TaggedItems({
  rows,
  title,
}: {
  rows: (Resource & { albumSlug: string })[];
  title: string;
}) {
  return (
    <>
      <a class={link} href="/admin/tags">
        ← All tags
      </a>
      <PageHero
        title={title}
        lede={rows.length ? `${rows.length} matching items` : "No matching items yet."}
      />
      <Card class="divide-y divide-border">
        {rows.map((r) => (
          <a
            class="flex items-center justify-between gap-4 p-4 break-all hover:text-primary"
            href={
              r.kind === "inbox"
                ? `/admin/inbox/${r.id}/download`
                : r.kind === "photos"
                  ? `/a/${r.albumSlug}/${r.id}`
                  : publicUrl(r.kind === "links" ? "shortlink" : r.kind.slice(0, -1), r.slug)
            }
          >
            {r.title}
            <span class="shrink-0 text-sm text-text-muted">
              {r.kind} {r.kind === "files" || r.kind === "inbox" ? "↓" : "↗"}
            </span>
          </a>
        ))}
      </Card>
    </>
  );
}
