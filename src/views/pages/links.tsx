import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { IconButton } from "@/components/icon-button";
import { ArrowUpRightIcon, CopyIcon, RotateIcon, TrashIcon } from "@/components/icons";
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
import { Sparkline } from "@/components/sparkline";
import { fullUrl, siteUrl } from "@/lib/config";
import { Layout } from "@/views/layout";

export type LinkRow = {
  id: string;
  slug: string;
  target: string;
  title: string | null;
  pageTitle: string | null;
  description: string | null;
  image: string | null;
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
          class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr] [&>div]:min-w-0"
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
          <div>
            <Label for="title">
              Title <span class="font-normal text-(--color-text-soft)">(optional)</span>
            </Label>
            <Input
              id="title"
              type="text"
              name="title"
              maxlength={200}
              placeholder="Defaults to the page title"
            />
          </div>
          <input type="hidden" id="pageTitle" name="pageTitle" value="" />
          <div class="sm:col-span-2">
            <Label for="description">
              Description <span class="font-normal text-(--color-text-soft)">(optional)</span>
            </Label>
            <Input
              id="description"
              name="description"
              maxlength={1000}
              placeholder="What is this link about?"
            />
          </div>
          <input type="hidden" id="image" name="image" value="" />
          <div class="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1">
            <Button id="suggest-link" variant="ghost">
              Suggest with AI
            </Button>
            <Button type="submit">Create link</Button>
          </div>
          <p
            id="suggest-status"
            role="status"
            class="col-span-full text-sm text-(--color-text-soft) empty:hidden"
          ></p>
          <div
            id="link-draft"
            hidden
            class="col-span-full space-y-3 rounded-xl border border-(--color-border) bg-(--color-bg-sunken) p-3"
          >
            <div class="flex items-center justify-between">
              <strong class="text-sm">AI suggestions</strong>
              <Button id="dismiss-draft" size="sm" variant="ghost">
                Dismiss
              </Button>
            </div>
            {["title", "description"].map((field) => (
              <div class="flex flex-wrap items-center gap-2">
                <p id={`draft-${field}`} class="min-w-0 flex-1 basis-56 text-sm break-words"></p>
                <Button id={`use-${field}`} size="sm" variant="ghost">
                  Use {field}
                </Button>
              </div>
            ))}
          </div>
        </form>
        <div
          id="link-preview"
          class="mt-4 flex items-start gap-3 rounded-xl border border-(--color-border) bg-(--color-bg-sunken) p-3"
          hidden
        >
          <img
            id="link-preview-img"
            alt=""
            referrerpolicy="no-referrer"
            class="h-[88px] w-[88px] shrink-0 rounded-lg bg-black/5 object-cover"
          />
          <div class="flex min-w-0 flex-col gap-1">
            <div
              id="link-preview-title"
              class="line-clamp-2 text-base font-semibold leading-snug"
            />
            <div
              id="link-preview-desc"
              class="line-clamp-2 text-sm leading-snug text-(--color-text-soft)"
            />
            <div
              id="link-preview-host"
              class="text-xs uppercase tracking-wide text-(--color-text-soft)"
            />
          </div>
        </div>
        <LinkPreviewScript />
      </CreateBar>
      <ShareList>
        <ShareListHead title="Your links" count={meta.total} noun="link" matching={meta.q}>
          <PanelSearch basePath="/admin/links" q={meta.q} placeholder="Search links…" />
        </ShareListHead>

        {rows.map((r) => {
          const url = fullUrl("shortlink", r.slug);
          const expired = !!(r.expiresAt && r.expiresAt <= now);
          const sub =
            r.description || (r.title && r.pageTitle) ? (
              <>
                {r.title && r.pageTitle && (
                  <span class="font-medium text-(--color-text)">{r.pageTitle}</span>
                )}
                {r.title && r.pageTitle && r.description && <span class="opacity-60"> · </span>}
                {r.description && <span>{r.description}</span>}
              </>
            ) : undefined;
          return (
            <ShareRow
              status={expired ? "Expired" : undefined}
              badge={r.image ? null : <KindBadge kind="shortlink" />}
              body={
                <RowBody
                  href={`/${r.slug}`}
                  title={r.description ?? r.target}
                  label={r.title ?? r.pageTitle ?? r.target}
                  prefix="/"
                  slug={r.slug}
                  thumb={r.image}
                  sub={sub}
                />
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
    </Layout>
  );
};

const LinkPreviewScript: FC = () => (
  <script
    dangerouslySetInnerHTML={{
      __html: `
        (function () {
          const form = document.getElementById('create-link-form');
          if (!form) return;
          const target = form.querySelector('#target');
          const titleEl = form.querySelector('#title');
          const pageTitleEl = form.querySelector('#pageTitle');
          const descEl = form.querySelector('#description');
          const imgEl = form.querySelector('#image');
          const preview = document.getElementById('link-preview');
          const pImg = document.getElementById('link-preview-img');
          const pTitle = document.getElementById('link-preview-title');
          const pDesc = document.getElementById('link-preview-desc');
          const pHost = document.getElementById('link-preview-host');
          function hostOf(u) { try { return new URL(u).host; } catch { return ''; } }
          const suggest = form.querySelector('#suggest-link');
          const status = form.querySelector('#suggest-status');
          const draft = form.querySelector('#link-draft');
          const placeholder = titleEl.placeholder;
          let previewRequest;
          let generation;
          let autoDescription = '';
          let autoTitle = '';

          function dismiss() {
            draft.hidden = true;
            status.textContent = '';
          }
          form.querySelector('#dismiss-draft').onclick = dismiss;
          target.addEventListener('input', () => {
            previewRequest?.abort();
            generation?.abort();
            previewRequest = generation = null;
            target.classList.remove('animate-pulse');
            suggest.disabled = false;
            dismiss();
            if (titleEl.value === autoTitle) titleEl.value = '';
            if (descEl.value === autoDescription) descEl.value = '';
            autoTitle = autoDescription = '';
            pageTitleEl.value = imgEl.value = '';
            titleEl.placeholder = placeholder;
            preview.hidden = true;
          });

          function fetchPreview() {
            const url = target.value.trim();
            if (!/^https?:[/][/]/i.test(url) || !target.validity.valid) return;
            if (previewRequest) return previewRequest.ready;
            const request = new AbortController();
            previewRequest = request;
            target.classList.add('animate-pulse');
            request.ready = (async () => {
              try {
                const res = await fetch('/admin/api/link-preview?url=' + encodeURIComponent(url), { signal: request.signal });
                if (!res.ok) return;
                const data = await res.json();
                if (request.signal.aborted || target.value.trim() !== url) return;
                pageTitleEl.value = (data.title || '').slice(0, 500);
                titleEl.placeholder = pageTitleEl.value || placeholder;
                if (!descEl.value) descEl.value = autoDescription = (data.description || '').slice(0, 1000);
                imgEl.value = data.image || '';
                pTitle.textContent = data.title || '';
                pDesc.textContent = data.description || '';
                pHost.textContent = [data.channel, hostOf(url)].filter(Boolean).join(' · ');
                pImg.hidden = !data.image;
                if (data.image) pImg.src = data.image;
                else pImg.removeAttribute('src');
                preview.hidden = !(data.title || data.description || data.image);
              } catch {} finally {
                if (!request.signal.aborted) target.classList.remove('animate-pulse');
              }
            })();
            return request.ready;
          }

          suggest.onclick = async () => {
            if (!target.reportValidity()) return;
            const url = target.value.trim();
            dismiss();
            if (!/^https?:[/][/]/i.test(url)) {
              status.textContent = 'Enter an HTTP or HTTPS link.';
              return;
            }
            const request = new AbortController();
            generation = request;
            suggest.disabled = true;
            status.textContent = 'Preparing suggestions… You can still create the link.';
            try {
              await fetchPreview();
              if (request.signal.aborted) return;
              const res = await fetch('/admin/api/link-suggestions', {
                method: 'POST', signal: request.signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({target:url, title:titleEl.value, pageTitle:pageTitleEl.value, description:descEl.value})
              });
              if (!res.ok) throw new Error();
              const data = await res.json();
              if (request.signal.aborted || target.value.trim() !== url) return;
              status.textContent = '';
              for (const field of ['title', 'description']) {
                form.querySelector('#draft-' + field).textContent = data[field];
                const button = form.querySelector('#use-' + field);
                button.disabled = false;
                button.onclick = () => {
                  if (field === 'title') titleEl.value = autoTitle = data.title;
                  else descEl.value = autoDescription = data.description;
                  button.disabled = true;
                  if (draft.querySelectorAll('button:disabled').length === 2) dismiss();
                };
              }
              draft.hidden = false;
            } catch {
              if (!request.signal.aborted) status.textContent = 'Suggestions unavailable. Try again or enter the details yourself.';
            } finally {
              if (!request.signal.aborted) suggest.disabled = false;
            }
          };
          target.addEventListener('blur', fetchPreview);
          target.addEventListener('paste', () => setTimeout(fetchPreview, 50));
        })();
      `,
    }}
  />
);

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "shareit";
  }
}
