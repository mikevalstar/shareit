import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { cls } from "@/components/cls";
import { IconButton } from "@/components/icon-button";
import { ArrowUpRightIcon, CopyIcon, RotateIcon, TrashIcon } from "@/components/icons";
import { Input } from "@/components/input";
import { InputGroup } from "@/components/input-group";
import { ShareThumbnail } from "@/components/share-thumbnail";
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
import { Sparkline } from "@/components/sparkline";
import { fullUrl, siteUrl } from "@/lib/config";
import { formatSize, publicUrl } from "@/lib/format";
import { Layout } from "@/views/layout";

export type FileRow = {
  id: string;
  slug: string;
  filename: string;
  fileCount?: number;
  size: number;
  expiresAt: Date | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

export const Files: FC<{
  kind?: "site" | "file";
  rows: FileRow[];
  suggestedSlug: string;
  now: Date;
  meta: PageMetaView;
}> = ({ kind = "file", rows, suggestedSlug, now, meta }) => {
  const site = kind === "site";
  const title = site ? "Sites" : "Files";
  const plural = site ? "sites" : "files";
  const base = `/admin/${plural}`;
  const prefix = site ? "/sites/" : "/f/";
  const host = hostOf(siteUrl);
  return (
    <Layout title={title} authed active={plural}>
      <PageHero
        title={title}
        lede={
          site
            ? "Drop a ZIP with index.html to deploy a static site. Use relative paths for assets and links."
            : "Drop a file anywhere on this page to upload it instantly."
        }
      />

      <CreateBar>
        <form
          id="upload-form"
          method="post"
          action={base}
          enctype="multipart/form-data"
          class={`grid items-end gap-3 [&>div]:min-w-0 ${site ? "md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]" : "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"}`}
        >
          <div>
            <Label for="file">{site ? "Site ZIP" : "File"}</Label>
            <Input
              id="file"
              type="file"
              accept={site ? ".zip" : undefined}
              name="file"
              required
              class="file:mr-3 file:rounded file:border-0 file:bg-(--color-muted-bg) file:px-3 file:py-0 file:text-(--color-text)"
            />
          </div>
          <div>
            <Label for="slug">Slug</Label>
            <InputGroup prefix={`${host}${prefix}`}>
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
          {site && (
            <div>
              <Label for="lifetime">Auto-delete</Label>
              <select class={cls.input} name="lifetime" id="lifetime">
                <option value="">Never</option>
                <option value="1">After 24 hours</option>
                <option value="7">After 7 days</option>
                <option value="30">After 30 days</option>
              </select>
            </div>
          )}
          <Button type="submit">{site ? "Deploy" : "Upload"}</Button>
        </form>
      </CreateBar>
      <ShareList>
        <ShareListHead title={`Your ${plural}`} count={meta.total} noun={kind} matching={meta.q}>
          <PanelSearch basePath={base} q={meta.q} placeholder={`Search ${plural}…`} />
        </ShareListHead>

        {rows.map((r) => {
          const url = fullUrl(kind, r.slug);
          const expired = !!(r.expiresAt && r.expiresAt <= now);
          return (
            <ShareRow
              status={expired ? "Expired" : undefined}
              badge={<ShareThumbnail kind={kind} id={r.id} href={publicUrl(kind, r.slug)} />}
              body={
                <RowBody
                  href={publicUrl(kind, r.slug)}
                  title={r.filename}
                  label={r.filename}
                  prefix={prefix}
                  slugSuffix={site ? "/" : undefined}
                  sub={site && r.expiresAt ? `Expires ${r.expiresAt.toISOString()}` : undefined}
                  slug={r.slug}
                />
              }
              meta={
                site
                  ? `${r.fileCount} ${r.fileCount === 1 ? "file" : "files"} · ${formatSize(r.size)}`
                  : formatSize(r.size)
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
                  <IconButton as="a" href={publicUrl(kind, r.slug)} title="Open" aria-label="Open">
                    <ArrowUpRightIcon />
                  </IconButton>
                  {site && !expired && (
                    <>
                      <Button variant="ghost" size="sm" popovertarget={`republish-${r.id}`}>
                        Republish
                      </Button>
                      <form
                        id={`republish-${r.id}`}
                        popover="auto"
                        method="post"
                        enctype="multipart/form-data"
                        action={`/admin/sites/${r.id}/republish`}
                        class="fixed inset-0 m-auto w-[min(28rem,calc(100%_-_2rem))] rounded-3xl border border-border bg-white p-6 text-text shadow-xl backdrop:bg-text/35"
                      >
                        <h2 class="font-display text-3xl">Republish site</h2>
                        <p class="my-4 break-words text-sm">
                          Replace all files at <strong>/sites/{r.slug}/</strong>. The address, views
                          and expiry stay the same.
                        </p>
                        <Label for={`zip-${r.id}`}>Replacement ZIP</Label>
                        <Input id={`zip-${r.id}`} type="file" name="file" accept=".zip" required />
                        <div class="mt-5 flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            popovertarget={`republish-${r.id}`}
                            popovertargetaction="hide"
                          >
                            Cancel
                          </Button>
                          <Button type="submit">Republish</Button>
                        </div>
                      </form>
                    </>
                  )}
                  <form
                    method="post"
                    action={`${base}/${r.id}/${site ? "delete" : "expire"}`}
                    onsubmit={
                      site
                        ? "return confirm('Permanently delete this site and all its files?')"
                        : undefined
                    }
                  >
                    <IconButton
                      type="submit"
                      title={site ? "Delete site" : expired ? "Unexpire" : "Expire"}
                      aria-label={site ? "Delete site" : expired ? "Unexpire" : "Expire"}
                    >
                      {!site && expired ? <RotateIcon /> : <TrashIcon />}
                    </IconButton>
                  </form>
                </>
              }
            />
          );
        })}

        {rows.length === 0 && (
          <EmptyState title={meta.q ? "No matches" : `No ${plural} yet`}>
            {meta.q
              ? "Try a different search term, or clear the filter."
              : site
                ? "Choose a ZIP above or drop it anywhere on this page."
                : "Upload one above — or drop it anywhere on this page."}
          </EmptyState>
        )}
        <Pagination meta={meta} />
      </ShareList>

      <div
        id="dropzone"
        class="pointer-events-none fixed inset-0 z-[1000] hidden bg-[color-mix(in_srgb,var(--color-primary)_75%,transparent)]"
      >
        <div class="rounded-3xl border-[3px] border-dashed border-white bg-[color-mix(in_srgb,var(--color-primary)_90%,black)] px-6 py-10 sm:px-24 sm:py-16 text-white shadow-[0_30px_80px_rgba(0,0,0,0.2)]">
          <span class="font-display text-5xl">Drop to {site ? "deploy" : "upload"}</span>
        </div>
      </div>

      <ClipboardScript />
      <script
        dangerouslySetInnerHTML={{
          __html: `
            const dz = document.getElementById('dropzone');
            const form = document.getElementById('upload-form');
            const input = document.getElementById('file');
            let depth = 0;
            const replacement = () => document.querySelector('form[popover]:popover-open input[type=file]');
            const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
            const show = () => {
              dz.classList.remove('hidden');
              dz.classList.add('flex','items-center','justify-center');
            };
            const hide = () => {
              dz.classList.add('hidden');
              dz.classList.remove('flex','items-center','justify-center');
            };
            window.addEventListener('dragenter', (e) => {
              if (!hasFiles(e)) return;
              if (replacement()) return;
              depth++;
              show();
            });
            window.addEventListener('dragover', (e) => {
              if (!hasFiles(e)) return;
              e.preventDefault();
            });
            window.addEventListener('dragleave', () => {
              depth = Math.max(0, depth - 1);
              if (depth === 0) hide();
            });
            window.addEventListener('drop', (e) => {
              if (!hasFiles(e)) return;
              e.preventDefault();
              depth = 0;
              hide();
              const f = e.dataTransfer.files?.[0];
              if (!f) return;
              const dt = new DataTransfer();
              dt.items.add(f);
              const zip = replacement();
              if (zip) {
                zip.files = dt.files;
                return;
              }
              input.files = dt.files;
              form.submit();
            });
          `,
        }}
      />
    </Layout>
  );
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "shareit";
  }
}
