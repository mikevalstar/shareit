import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  CopyIcon,
  ImageIcon,
  PencilIcon,
  RotateIcon,
  TrashIcon,
  XIcon,
} from "@/components/icons";
import { Input } from "@/components/input";
import { InputGroup } from "@/components/input-group";
import { KindBadge } from "@/components/kind-badge";
import { Label } from "@/components/label";
import { PageHero } from "@/components/page-hero";
import { type PageMetaView, Pagination, PanelSearch } from "@/components/pagination";
import {
  CreateBar,
  EmptyState,
  RowBody,
  RowTime,
  RowViews,
  ShareList,
  ShareListHead,
  ShareRow,
} from "@/components/share-list";
import { Textarea } from "@/components/textarea";
import { Sparkline } from "@/components/sparkline";
import { fullUrl, siteUrl } from "@/lib/config";
import { staticUrl } from "@/lib/static-url";
import { Layout } from "@/views/layout";

const modalSrc = await staticUrl("edit-link.js");
const editorSrc = await staticUrl("link-editor.js");

export type LinkRow = {
  id: string;
  slug: string;
  target: string;
  title: string | null;
  pageTitle: string | null;
  description: string | null;
  image: string | null;
  pending: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

export const Links: FC<{
  rows: LinkRow[];
  suggestedSlug: string;
  now: Date;
  meta: PageMetaView;
}> = ({ rows, suggestedSlug, now, meta }) => {
  const host = hostOf(siteUrl);
  return (
    <Layout title="Links" authed active="links">
      <PageHero title="Short links" lede="Turn a long URL into a short, shareable link." />

      <CreateBar>
        <form
          id="create-link-form"
          method="post"
          action="/admin/links"
          class="grid gap-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] [&>div]:min-w-0"
        >
          <div>
            <Label for="target">Target URL</Label>
            <Input
              id="target"
              type="url"
              name="target"
              required
              placeholder="https://example.com/very/long/path"
            />
          </div>
          <div>
            <Label for="slug">Slug</Label>
            <InputGroup prefix={`${host}/`}>
              <Input
                id="slug"
                type="text"
                name="slug"
                value={suggestedSlug}
                pattern="[a-zA-Z0-9_\-]{1,40}"
                class="font-mono"
              />
            </InputGroup>
          </div>
          <input type="hidden" id="pageTitle" name="pageTitle" value="" />
          <input type="hidden" id="image" name="image" value="" />
          <div class="col-span-full flex flex-col gap-4 border-t border-border pt-4 sm:flex-row">
            <img
              id="link-preview-img"
              alt=""
              hidden
              referrerpolicy="no-referrer"
              class="aspect-video w-32 shrink-0 self-start rounded-xl bg-bg-sunken object-cover sm:mt-7 sm:w-44 lg:w-56"
            />
            <div class="min-w-0 flex-1 space-y-3">
              <p
                id="link-preview-host"
                class="truncate text-xs font-semibold text-text-muted empty:hidden"
              ></p>
              <div>
                <DraftLabel field="title" label="Title" />
                <Input
                  id="title"
                  name="title"
                  maxlength={200}
                  placeholder="Defaults to the page title"
                />
              </div>
              <div>
                <DraftLabel field="description" label="Description" />
                <Textarea
                  id="description"
                  name="description"
                  maxlength={1000}
                  rows={3}
                  class="block resize-y font-sans!"
                  placeholder="What is this link about?"
                />
              </div>
            </div>
          </div>
          <div class="col-span-full flex flex-wrap items-center gap-3">
            <p
              id="suggest-status"
              role="status"
              class="min-w-0 text-sm text-text-muted empty:hidden"
            ></p>
            <Button id="suggest-link" variant="ghost" size="sm" hidden>
              Try again
            </Button>
            <Button class="ml-auto" type="submit">
              Create link
            </Button>
          </div>
        </form>
        <script src={editorSrc} defer />
      </CreateBar>
      <ShareList>
        <ShareListHead title="Your links" count={meta.total} noun="link" matching={meta.q}>
          <PanelSearch basePath="/admin/links" q={meta.q} placeholder="Search links…" />
        </ShareListHead>

        {rows.map((r) => {
          const url = fullUrl("shortlink", r.slug);
          const expired = !!(r.expiresAt && r.expiresAt <= now);
          const subtitle = [r.title && r.pageTitle !== r.title ? r.pageTitle : null, r.description]
            .filter(Boolean)
            .join(" · ");
          return (
            <ShareRow
              status={expired ? "Expired" : undefined}
              badge={
                <a href={`/${r.slug}`} aria-label={`Open /${r.slug}`}>
                  <img
                    id={`thumb-${r.id}`}
                    src={r.image ?? undefined}
                    hidden={!r.image}
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    class="peer aspect-video w-24 rounded-lg bg-(--color-bg-sunken) object-cover sm:w-36"
                    onerror="this.hidden=true"
                  />
                  <span class="hidden peer-[[hidden]]:block">
                    <KindBadge kind="shortlink" />
                  </span>
                </a>
              }
              body={
                <div class="min-w-0" id={`body-${r.id}`}>
                  <RowBody
                    href={`/${r.slug}`}
                    title={r.description ?? r.target}
                    label={<span data-link-title>{r.title ?? r.pageTitle ?? r.target}</span>}
                    prefix="/"
                    slug={r.slug}
                    sub={<span data-link-description>{subtitle}</span>}
                  />
                  <span
                    role="status"
                    hidden={!r.pending}
                    data-pending
                    class="text-xs text-text-muted"
                  >
                    Finishing link details…
                  </span>
                </div>
              }
              spark={<Sparkline values={r.spark} />}
              views={<RowViews count={r.views} />}
              time={<RowTime date={r.createdAt} now={now} />}
              actions={
                <>
                  <IconButton
                    type="button"
                    class="copy-btn"
                    data-clipboard-text={url}
                    title="Copy full URL"
                    aria-label="Copy full URL"
                  >
                    <CopyIcon />
                  </IconButton>
                  <IconButton as="a" href={`/${r.slug}`} title="Open" aria-label="Open">
                    <ArrowUpRightIcon />
                  </IconButton>
                  <IconButton
                    type="button"
                    data-edit-link={r.id}
                    data-expired={expired ? "yes" : "no"}
                    title="Edit link"
                    aria-label={`Edit /${r.slug}`}
                  >
                    <PencilIcon />
                  </IconButton>
                  <form method="post" action={`/admin/links/${r.id}/expire`}>
                    <IconButton
                      type="submit"
                      title={expired ? "Unexpire" : "Expire"}
                      aria-label={expired ? "Unexpire" : "Expire"}
                    >
                      {expired ? <RotateIcon /> : <TrashIcon />}
                    </IconButton>
                  </form>
                </>
              }
            />
          );
        })}

        {rows.length === 0 && (
          <EmptyState title={meta.q ? "No matches" : "No short links yet"}>
            {meta.q
              ? "Try a different search term, or clear the filter."
              : "Create your first one with the form above."}
          </EmptyState>
        )}
        <Pagination meta={meta} />
      </ShareList>

      <ClipboardScript />
      <dialog
        id="edit-link"
        aria-labelledby="edit-heading"
        class="m-auto max-h-[90dvh] w-[min(36rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-border bg-white p-0 text-text shadow-paper backdrop:bg-slate-950/40"
      >
        <form id="edit-link-form" class="space-y-4 p-5 sm:p-6">
          <div class="flex items-center justify-between">
            <h2 id="edit-heading" class="font-display text-2xl font-bold">
              Edit link
            </h2>
            <IconButton type="button" data-close aria-label="Close">
              <XIcon />
            </IconButton>
          </div>
          <div>
            <Label for="edit-target">Destination</Label>
            <Input id="edit-target" readonly class="bg-bg-sunken! text-text-muted!" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <img
              id="edit-image"
              hidden
              alt=""
              referrerpolicy="no-referrer"
              class="aspect-video w-36 rounded-lg object-cover"
            />
            {process.env.LINK_SCREENSHOTS !== "off" && (
              <Button id="edit-capture" variant="ghost" size="sm">
                <ImageIcon /> Capture screenshot
              </Button>
            )}
            <span role="status" id="capture-status" class="text-xs text-text-muted empty:hidden" />
          </div>
          <div>
            <Label for="edit-title">Title</Label>
            <Input id="edit-title" maxlength={200} />
          </div>
          <div>
            <Label for="edit-description">Description</Label>
            <Textarea
              id="edit-description"
              rows={4}
              maxlength={1000}
              class="block resize-y font-sans!"
            />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <Button id="edit-generate" size="sm" variant="ghost">
              Regenerate with AI
            </Button>
            <button
              type="button"
              hidden
              id="edit-undo"
              class="cursor-pointer text-sm font-semibold text-primary"
            >
              Undo draft
            </button>
          </div>
          <p role="status" id="edit-status" class="text-sm text-text-muted empty:hidden"></p>
          <div class="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="ghost" data-close>
              Cancel
            </Button>
            <Button type="submit" id="edit-save">
              Save changes
            </Button>
          </div>
        </form>
      </dialog>
      <script src={modalSrc} defer />
    </Layout>
  );
};

const DraftLabel: FC<{ field: string; label: string }> = ({ field, label }) => (
  <div class="flex items-baseline justify-between">
    <Label for={field}>
      {label} <span class="font-normal text-text-muted">(optional)</span>
    </Label>
    <button
      type="button"
      id={`undo-${field}`}
      hidden
      class="cursor-pointer text-xs font-semibold text-primary hover:underline"
    >
      Undo {field}
    </button>
  </div>
);

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "shareit";
  }
}
