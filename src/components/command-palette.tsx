import type { FC } from "hono/jsx";
import { House, MapPin, Settings, Tags } from "lucide-static";
import { ArrowUpRightIcon, Icon, SearchIcon, XIcon } from "./icons";
import { Kbd } from "./kbd";
import { KindBadge } from "./kind-badge";
import { staticUrl } from "@/lib/static-url";

const script = await staticUrl("command-palette.js");
const actions = [
  ["shortlink", "Create short link", "/admin/links"],
  ["file", "Upload file", "/admin/files"],
  ["snippet", "New snippet", "/admin/new/snippet"],
  ["poll", "New poll", "/admin/new/poll"],
  ["album", "New album", "/admin/new/album"],
  ["video", "Upload video", "/admin/videos"],
] as const;
const heading = "px-3 pt-3 pb-1 text-xs font-bold tracking-wider uppercase text-text-muted";
const row =
  "flex min-h-11 items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-semibold aria-selected:bg-primary-light aria-selected:text-primary [&>span[role=img]]:size-8 [&>span[role=img]]:rounded-lg";

type Page = { label: string; href: string; icon: FC<{ size?: number }> };

export const CommandPalette: FC<{ pages: Page[] }> = ({ pages }) => {
  const destinations: Page[] = [
    { label: "Dashboard", href: "/admin", icon: () => <Icon svg={House} /> },
    ...pages,
    { label: "Visitors", href: "/admin/visitors", icon: () => <Icon svg={MapPin} /> },
    { label: "Tags", href: "/admin/tags", icon: () => <Icon svg={Tags} /> },
    { label: "Settings", href: "/admin/settings", icon: () => <Icon svg={Settings} /> },
  ];
  return (
    <>
      <button
        id="palette-trigger"
        hidden
        type="button"
        aria-label="Open command palette"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+k Control+k"
        class="ml-auto flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 text-text-muted hover:text-primary xl:order-1 xl:ml-0 xl:h-9 xl:px-2"
      >
        <SearchIcon size={18} />
        <span class="hidden xl:inline">
          <Kbd>
            <span data-shortcut>⌘K</span>
          </Kbd>
        </span>
      </button>
      <dialog
        id="palette"
        aria-label="Command palette"
        class="fixed inset-x-0 top-auto bottom-0 mx-auto h-[85dvh] max-h-[85dvh] sm:h-auto w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] text-text shadow-2xl backdrop:bg-slate-950/35 backdrop:backdrop-blur-xs open:flex sm:top-[10dvh] sm:bottom-auto sm:max-h-[min(80dvh,36rem)] sm:max-w-xl sm:rounded-2xl sm:pb-0"
      >
        <div class="flex shrink-0 touch-pan-x items-center gap-3 border-b border-border px-4 py-3 text-text-muted">
          <SearchIcon size={21} />
          <input
            autofocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-options"
            aria-autocomplete="list"
            aria-label="Search shares or run a command"
            autocomplete="off"
            placeholder="Search shares or run a command…"
            class="min-w-0 flex-1 text-base text-text outline-none"
          />
          <button
            type="button"
            aria-label="Close command palette"
            class="grid size-10 cursor-pointer place-items-center rounded-lg hover:bg-muted-bg"
          >
            <XIcon class="sm:hidden" />
            <span class="hidden sm:inline">
              <Kbd>esc</Kbd>
            </span>
          </button>
        </div>
        <div class="overflow-y-auto overscroll-contain p-2">
          <div role="listbox" id="palette-options" aria-label="Commands and shares">
            <section role="group" aria-label="Quick actions">
              <h2 class={heading}>Quick actions</h2>
              {actions.map(([kind, label, href]) => (
                <a role="option" tabindex={-1} class={row} href={href}>
                  <KindBadge kind={kind} size={16} />
                  {label}
                </a>
              ))}
            </section>
            <section role="group" aria-label="Shares" data-results hidden>
              <h2 class={heading}>Recent shares</h2>
              <div></div>
            </section>
            <section role="group" aria-label="Navigation">
              <h2 class={heading}>Go to</h2>
              {destinations.map((page) => (
                <a role="option" tabindex={-1} class={row} href={page.href}>
                  <span class="grid size-8 place-items-center text-text-muted">
                    <page.icon size={17} />
                  </span>
                  {page.label}
                </a>
              ))}
            </section>
          </div>
          <p role="status" class="p-3 text-center text-sm text-text-muted empty:hidden"></p>
        </div>
        <div class="hidden shrink-0 items-center gap-2 border-t border-border bg-bg px-5 py-3 text-xs text-text-muted sm:flex">
          <Kbd>↑ ↓</Kbd> Navigate <Kbd>↵</Kbd> Open <span class="ml-auto">Type to filter</span>
        </div>
        <template>
          <a role="option" tabindex={-1} class={row}>
            <span class="grid size-8 shrink-0 place-items-center text-text-muted">
              <ArrowUpRightIcon size={17} />
            </span>
            <span class="truncate"></span>
            <small class="ml-auto text-xs font-medium text-text-muted capitalize"></small>
          </a>
        </template>
      </dialog>
      <script defer src={script} />
    </>
  );
};
