import { CommandPalette } from "@/components/command-palette";
import { InboxFileDialog } from "@/components/inbox-file-dialog";
import { ItemTagsDialog } from "@/components/item-tags";
import type { FC, PropsWithChildren } from "hono/jsx";
import { LogOut, Settings, Video } from "lucide-static";
import { Brand } from "@/components/brand-mark";
import {
  CodeIcon,
  FileIcon,
  FileTextIcon,
  GlobeIcon,
  Icon,
  ImagesIcon,
  InboxIcon,
  LinkIcon,
  MenuIcon,
  VoteIcon,
  XIcon,
} from "@/components/icons";
import { staticUrl } from "@/lib/static-url";

export type NavKey =
  | "tags"
  | "settings"
  | "home"
  | "links"
  | "videos"
  | "files"
  | "sites"
  | "snippets"
  | "plans"
  | "polls"
  | "albums"
  | "inbox"
  | "dashboard"
  | null;

type NavItem = { key: NavKey; label: string; href: string; icon: FC<{ size?: number }> };

const NAV_ITEMS: NavItem[] = [
  { key: "links", label: "Links", href: "/admin/links", icon: LinkIcon },
  { key: "files", label: "Files", href: "/admin/files", icon: FileIcon },
  { key: "sites", label: "Sites", href: "/admin/sites", icon: GlobeIcon },
  { key: "snippets", label: "Snippets", href: "/admin/snippets", icon: CodeIcon },
  { key: "plans", label: "Plans", href: "/admin/plans", icon: FileTextIcon },
  { key: "polls", label: "Polls", href: "/admin/polls", icon: VoteIcon },
  { key: "albums", label: "Albums", href: "/admin/albums", icon: ImagesIcon },
  {
    key: "videos",
    label: "Videos",
    href: "/admin/videos",
    icon: ({ size }) => <Icon svg={Video} size={size} />,
  },
  { key: "inbox", label: "Inbox", href: "/admin/inbox", icon: InboxIcon },
];

const SettingsLink: FC<{ active?: NavKey; mobile?: boolean }> = ({ active, mobile }) => (
  <a
    href="/admin/settings"
    title="Settings"
    aria-label="Settings"
    aria-current={active === "settings" ? "page" : active === "tags" ? "location" : undefined}
    class={`flex items-center gap-3 text-sm font-medium hover:bg-muted-bg hover:text-text aria-[current]:bg-primary-light aria-[current]:text-primary ${mobile ? "rounded-xl px-4 py-3" : "rounded-lg p-2 text-text-muted"}`}
  >
    <Icon svg={Settings} />
    {mobile && "Settings"}
  </a>
);

const Navigation: FC<{ active?: NavKey }> = ({ active }) => (
  <header class="sticky top-0 z-50 border-b border-border bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
    <div class="mx-auto flex h-16 max-w-[1248px] items-center justify-between gap-2 px-4 sm:h-[76px] sm:px-8">
      <Brand href="/admin" />
      <CommandPalette pages={NAV_ITEMS} />
      <details id="mobile-nav" class="group relative xl:hidden">
        <summary
          aria-label="Menu"
          class="grid size-11 cursor-pointer list-none place-items-center rounded-xl border border-border bg-white [&::-webkit-details-marker]:hidden"
        >
          <MenuIcon size={21} class="group-open:hidden" />
          <span class="hidden group-open:flex">
            <XIcon size={21} />
          </span>
        </summary>
        <nav
          aria-label="Mobile"
          class="absolute right-0 top-[calc(100%+.5rem)] max-h-[calc(100dvh-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border bg-white p-2 shadow-xl"
        >
          <NavLinks active={active} mobile />
          <form method="post" action="/logout" class="mt-2 border-t border-border pt-2">
            <SettingsLink active={active} mobile />
            <button
              class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium hover:bg-bg-sunken"
              type="submit"
            >
              <Icon svg={LogOut} /> Sign out
            </button>
          </form>
        </nav>
      </details>
      <nav aria-label="Main" class="hidden items-center gap-1 xl:flex">
        <NavLinks active={active} />
      </nav>
      <form method="post" action="/logout" class="order-2 hidden items-center gap-1 xl:flex">
        <SettingsLink active={active} />
        <button
          class="inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-text-muted hover:text-primary"
          type="submit"
        >
          <Icon svg={LogOut} /> Sign out
        </button>
      </form>
    </div>
  </header>
);

const NavLinks: FC<{ active?: NavKey; mobile?: boolean }> = ({ active, mobile }) => (
  <>
    {NAV_ITEMS.map((item) => (
      <a
        href={item.href}
        aria-current={active === item.key ? "page" : undefined}
        class={`flex items-center gap-3 text-sm font-semibold text-text-muted hover:bg-muted-bg hover:text-text aria-[current]:bg-primary-light aria-[current]:text-primary ${mobile ? "rounded-xl px-4 py-3" : "rounded-full px-3 py-2"}`}
      >
        {mobile && <item.icon size={18} />}
        {item.label}
      </a>
    ))}
  </>
);

const TOUCH_ICON = await staticUrl("icon-180.png");
const LAKE = await staticUrl("lake.webp");
const CSS_HREF = await staticUrl("app.css");

/* Link-preview tags. Slack reads og:* and shows twitter:label/data pairs as extra fields. */
export type OgMeta = {
  title: string;
  description?: string;
  url: string;
  image?: string;
  /* Defaults to the 1200×630 generated cards; photos pass their real size. */
  imageSize?: [width: number, height: number];
  labels?: [label: string, data: string][];
};

export const Layout: FC<
  PropsWithChildren<{
    title?: string;
    authed?: boolean;
    active?: NavKey;
    og?: OgMeta;
    scenic?: boolean;
    installable?: boolean;
    viewer?: boolean;
    fullBleed?: boolean;
  }>
> = ({
  title,
  authed,
  active,
  og,
  scenic,
  viewer,
  fullBleed,
  installable = authed && !og && !viewer,
  children,
}) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta
        name="viewport"
        content={`width=device-width, initial-scale=1${installable ? ", viewport-fit=cover" : ""}`}
      />
      <link rel="apple-touch-icon" href={TOUCH_ICON} />
      <link rel="icon" type="image/png" sizes="180x180" href={TOUCH_ICON} />
      {installable && (
        <>
          <link rel="manifest" href="/static/shareit.webmanifest" />
          <meta name="apple-mobile-web-app-title" content="ShareIt" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="theme-color" content="#f8f8f5" />
        </>
      )}
      <title>{title ? `${title} · shareit` : "shareit"}</title>
      {og && (
        <>
          <meta property="og:site_name" content="shareit" />
          <meta property="og:type" content="website" />
          <meta property="og:title" content={og.title} />
          <meta property="og:url" content={og.url} />
          {og.description && <meta property="og:description" content={og.description} />}
          {og.description && <meta name="description" content={og.description} />}
          {og.image && (
            <>
              <meta property="og:image" content={og.image} />
              <meta property="og:image:width" content={String(og.imageSize?.[0] ?? 1200)} />
              <meta property="og:image:height" content={String(og.imageSize?.[1] ?? 630)} />
              <meta name="twitter:card" content="summary_large_image" />
            </>
          )}
          {og.labels?.map(([label, data], i) => (
            <>
              <meta name={`twitter:label${i + 1}`} content={label} />
              <meta name={`twitter:data${i + 1}`} content={data} />
            </>
          ))}
        </>
      )}
      <link rel="icon" href="/static/plane.svg" type="image/svg+xml" />
      <link rel="stylesheet" href={CSS_HREF} />
    </head>
    <body
      class={`${installable ? "pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]" : ""} relative font-sans text-text antialiased selection:bg-primary-light selection:text-text ${scenic ? "bg-[#fff7ea]" : "bg-bg"}`}
    >
      {authed && !viewer && <Navigation active={active} />}
      {scenic && (
        <div class="pointer-events-none absolute inset-0 -z-10 bg-linear-to-b from-[#fffaf2] to-paper">
          <img
            alt=""
            src={LAKE}
            fetchpriority="high"
            class="absolute bottom-0 h-[64svh] w-full object-cover object-bottom mask-t-from-75% [@media(min-aspect-ratio:19/10)]:object-fill [@media(min-aspect-ratio:19/10)]:h-[60svh]"
          />
        </div>
      )}
      <main
        class={
          fullBleed
            ? "[overflow-wrap:anywhere]"
            : scenic
              ? "mx-auto flex min-h-svh max-w-[1440px] flex-col px-5 sm:px-10 lg:px-16"
              : "mx-auto max-w-[1248px] px-4 pt-7 pb-16 [overflow-wrap:anywhere] sm:px-8 sm:pt-10"
        }
      >
        {!authed && !scenic && !viewer && !fullBleed && (
          <div class="mb-10 flex justify-center sm:mb-14">
            <Brand />
          </div>
        )}
        {children}
      </main>
      {authed && (active === "inbox" || active === "tags") && <InboxFileDialog />}
      {authed && !viewer && active !== "tags" && active !== "settings" && <ItemTagsDialog />}
      {authed && !viewer && (
        <script
          dangerouslySetInnerHTML={{
            __html: `
            navigator.serviceWorker?.addEventListener('message', (event) => {
              if (event.data === 'open-inbox') location.assign('/admin/inbox');
            });
            const m = document.getElementById('mobile-nav');
            if (m) {
              document.addEventListener('click', (e) => {
                if (m.open && !m.contains(e.target)) m.open = false;
              });
              document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && m.open) {
                  m.open = false;
                  m.querySelector('summary').focus();
                }
              });
              const mq = window.matchMedia('(min-width: 1024px)');
              mq.addEventListener('change', () => { if (mq.matches) m.open = false; });
            }
          `,
          }}
        />
      )}
    </body>
  </html>
);
