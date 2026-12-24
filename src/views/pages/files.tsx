import { Film } from "lucide-static";
import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { cls } from "@/components/cls";
import { IconButton } from "@/components/icon-button";
import {
  Icon,
  ArrowUpRightIcon,
  CopyIcon,
  PencilIcon,
  RotateIcon,
  TrashIcon,
} from "@/components/icons";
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
import { Textarea } from "@/components/textarea";
import { Sparkline } from "@/components/sparkline";
import { fullUrl, siteUrl } from "@/lib/config";
import { formatSize, publicUrl } from "@/lib/format";
import { type VideoJob, chunkSize, videoAccept, videoLimit } from "@/lib/videos";
import { staticUrl } from "@/lib/static-url";
import { Layout } from "@/views/layout";

const uploadScript = await staticUrl("video-upload.js");

export type FileRow = {
  job?: VideoJob;
  id: string;
  slug: string;
  filename: string;
  fileCount?: number;
  description?: string | null;
  descriptionStatus?: "idle" | "pending" | "failed";
  size: number;
  expiresAt: Date | null;
  createdAt: Date;
  views: number;
  spark: number[];
};

export const Files: FC<{
  kind?: "site" | "file" | "video";
  rows: FileRow[];
  suggestedSlug: string;
  now: Date;
  meta: PageMetaView;
}> = ({ kind = "file", rows, suggestedSlug, now, meta }) => {
  const site = kind === "site";
  const video = kind === "video";
  const title = video ? "Videos" : site ? "Sites" : "Files";
  const plural = video ? "videos" : site ? "sites" : "files";
  const base = `/admin/${plural}`;
  const prefix = video ? "/v/" : site ? "/sites/" : "/f/";
  const host = hostOf(siteUrl);
  return (
    <Layout title={title} authed active={plural}>
      <PageHero
        title={title}
        lede={
          video
            ? "Drop an MP4, MOV or WebM up to 10 GB. Share the link as soon as the upload finishes."
            : site
              ? "Drop a ZIP with index.html to deploy a static site. Use relative paths for assets and links."
              : "Drop a file or paste an image to upload it instantly."
        }
      />

      <CreateBar>
        <form
          id="upload-form"
          data-chunk={video ? chunkSize : undefined}
          data-limit={video ? videoLimit : undefined}
          method="post"
          action={base}
          enctype="multipart/form-data"
          class={`grid items-end gap-3 [&>div]:min-w-0 ${site ? "md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]" : "md:grid-cols-2"}`}
        >
          <div>
            <Label for="file">{video ? "Video" : site ? "Site ZIP" : "File"}</Label>
            <Input
              id="file"
              type="file"
              accept={video ? videoAccept : site ? ".zip" : undefined}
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
          {!site && (
            <div class="col-span-full border-t border-border pt-4">
              <Label for="description">Description (optional)</Label>
              <Textarea
                id="description"
                name="description"
                rows={3}
                class="block resize-y font-sans!"
                maxlength={500}
                placeholder={video ? "Private notes for search" : "Leave blank for AI on images"}
              />
            </div>
          )}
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
          {video && (
            <div class="col-span-full">
              <div class="flex items-center justify-between gap-3">
                <p
                  id="video-status"
                  class="text-sm text-text-muted [overflow-wrap:anywhere]"
                  role="status"
                >
                  Videos are converted to 720p or smaller. Originals are removed after processing.
                </p>
                <button
                  type="button"
                  hidden
                  id="pause-upload"
                  class="cursor-pointer text-sm font-semibold text-primary"
                >
                  Pause
                </button>
              </div>
              <progress
                id="upload-progress"
                hidden
                max="100"
                class="mt-2 h-2 w-full accent-primary"
              />
            </div>
          )}
          <Button type="submit" class={site ? undefined : "col-span-full ml-auto"}>
            {site ? "Deploy" : "Upload"}
          </Button>
        </form>
      </CreateBar>
      <ShareList rows={rows}>
        <ShareListHead title={`Your ${plural}`} count={meta.total} noun={kind} matching={meta.q}>
          <PanelSearch basePath={base} q={meta.q} placeholder={`Search ${plural}…`} />
        </ShareListHead>

        {rows.map((r) => {
          const url = fullUrl(kind, r.slug);
          const expired = !!(r.expiresAt && r.expiresAt <= now);
          return (
            <ShareRow
              tags={{ kind: site ? "sites" : "files", id: r.id }}
              status={expired ? "Expired" : undefined}
              badge={
                r.job && r.job.state !== "ready" ? (
                  <a
                    href={publicUrl(kind, r.slug)}
                    aria-label="Open processing page"
                    class="grid aspect-video w-24 place-items-center rounded-lg bg-primary-light text-primary sm:w-36"
                  >
                    <Icon svg={Film} size={23} />
                  </a>
                ) : (
                  <ShareThumbnail
                    kind={video ? "file" : kind}
                    id={r.id}
                    href={publicUrl(kind, r.slug)}
                  />
                )
              }
              body={
                <>
                  <RowBody
                    href={publicUrl(kind, r.slug)}
                    title={r.filename}
                    label={r.filename}
                    prefix={prefix}
                    slugSuffix={site ? "/" : undefined}
                    sub={
                      r.descriptionStatus ? (
                        <span aria-live="polite">
                          <span id={`status-${r.id}`}>
                            {r.descriptionStatus === "pending"
                              ? "Generating description… "
                              : r.descriptionStatus === "failed"
                                ? "Couldn’t generate description. Try again. "
                                : ""}
                          </span>
                          <span id={`caption-${r.id}`}>{r.description}</span>
                        </span>
                      ) : site && r.expiresAt ? (
                        `Expires ${r.expiresAt.toISOString()}`
                      ) : (
                        r.description
                      )
                    }
                    slug={r.slug}
                  />
                  {video && <VideoStatus job={r.job} />}
                </>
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
                  {r.descriptionStatus && (
                    <Button
                      variant="ghost"
                      size="sm"
                      data-describe={r.id}
                      disabled={r.descriptionStatus === "pending"}
                      title="Generate image description"
                    >
                      {r.description ? "Regenerate" : "Generate"}
                    </Button>
                  )}
                  {!site && (
                    <>
                      <IconButton
                        type="button"
                        popovertarget={`edit-${r.id}`}
                        title="Edit description"
                        aria-label="Edit description"
                      >
                        <PencilIcon />
                      </IconButton>
                      <form
                        id={`edit-${r.id}`}
                        popover="auto"
                        method="post"
                        action={`${base}/${r.id}/description`}
                        class="fixed inset-0 m-auto w-[min(28rem,calc(100%_-_2rem))] rounded-3xl border border-border bg-white p-6 text-text shadow-xl backdrop:bg-text/35"
                      >
                        <Label for={`description-${r.id}`}>
                          {video ? "Video" : "File"} description
                        </Label>
                        <textarea
                          class={cls.input}
                          name="description"
                          id={`description-${r.id}`}
                          rows={5}
                          maxlength={500}
                        >
                          {r.description}
                        </textarea>
                        <div class="mt-5 flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            popovertarget={`edit-${r.id}`}
                            popovertargetaction="hide"
                          >
                            Cancel
                          </Button>
                          <Button type="submit">Save</Button>
                        </div>
                      </form>
                    </>
                  )}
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
              ? (meta.error ?? "Try a different search term, or clear the filter.")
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
      {video && <script type="module" src={uploadScript} />}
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
            function upload(file) {
              const dt = new DataTransfer();
              dt.items.add(file);
              const zip = replacement();
              if (zip) {
                zip.files = dt.files;
                return;
              }
              input.files = dt.files;
              form.requestSubmit();
            }
            if (!${site || video}) {
              document.querySelectorAll('[data-describe]').forEach(button => {
                const id = button.dataset.describe;
                const url = '/admin/files/' + id;
                const status = document.getElementById('status-' + id);
                const caption = document.getElementById('caption-' + id);
                const editor = document.getElementById('description-' + id);
                async function update(start) {
                  button.disabled = true;
                  status.textContent = 'Generating description… ';
                  try {
                    const response = await fetch(url + (start ? '/describe' : '/description'), {
                      method: start ? 'POST' : 'GET', redirect: 'error'
                    });
                    if (!response.ok) throw new Error();
                    const result = await response.json();
                    if (result.status === 'pending') {
                      setTimeout(() => update(false), 1500);
                      return;
                    }
                    if (result.status === 'failed') throw new Error();
                    if (editor.value === caption.textContent) editor.value = result.description || '';
                    caption.textContent = result.description || '';
                    button.textContent = result.description ? 'Regenerate' : 'Generate';
                    status.textContent = '';
                  } catch {
                    status.textContent = 'Couldn’t generate description. Try again. ';
                  }
                  button.disabled = false;
                }
                button.addEventListener('click', () => update(true));
                if (button.disabled) update(false);
              });
              window.addEventListener('paste', (e) => {
                if (e.defaultPrevented || e.target.isContentEditable ||
                    e.target.closest?.('input:not([type=file]), textarea, select')) return;
                const image = Array.from(e.clipboardData?.files || []).find(file => file.type.startsWith('image/'));
                if (!image) return;
                e.preventDefault();
                upload(image);
              });
            }
            window.addEventListener('drop', (e) => {
              if (!hasFiles(e)) return;
              e.preventDefault();
              depth = 0;
              hide();
              const f = e.dataTransfer.files?.[0];
              if (f) upload(f);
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

const VideoStatus: FC<{ job?: VideoJob }> = ({ job }) => {
  if (!job || job.state === "ready")
    return <span class="text-xs font-semibold text-success">Ready</span>;
  if (job.state === "failed" || job.state === "abandoned")
    return (
      <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-danger">
        <span>Failed · {job.error}</span>
        {job.state === "failed" && (
          <form method="post" action={`/admin/videos/${job.id}/retry`}>
            <Button size="sm" variant="ghost" type="submit">
              Retry
            </Button>
          </form>
        )}
      </div>
    );
  return (
    <div class="mt-2 max-w-sm text-xs font-semibold text-primary tabular-nums" data-job={job.id}>
      <span role="status">
        {job.state === "queued"
          ? "Queued"
          : job.state === "publishing"
            ? "Publishing…"
            : `Transcoding · ${job.progress}%`}
      </span>
      <progress
        class="mt-1 block h-1.5 w-full accent-primary"
        max="100"
        value={job.state === "transcoding" ? job.progress : undefined}
      />
    </div>
  );
};
