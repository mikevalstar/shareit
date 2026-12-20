import { ItemTagsButton } from "@/components/item-tags";
import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ClipboardScript } from "@/components/clipboard-script";
import { cls } from "@/components/cls";
import { FormError, Submit } from "@/components/form-page";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  TrashIcon,
} from "@/components/icons";
import { LinkButton } from "@/components/link-button";
import { PageHero } from "@/components/page-hero";
import { formatNumber, formatSize } from "@/lib/format";
import { Layout } from "@/views/layout";
import { AlbumFields, type AlbumFormValues } from "./album-form";

export type AdminPhoto = {
  id: string;
  filename: string;
  thumb: string;
  page: string;
  taken: string | null;
  views: number;
  downloads: number;
};

export type AlbumManageProps = {
  id: string;
  slug: string;
  url: string;
  values: AlbumFormValues;
  photos: AdminPhoto[];
  totalBytes: number;
  manualOrder: boolean;
  expired: boolean;
  error?: string;
  saved?: boolean;
};

/* Also rendered alone as the upload endpoint's response, so new uploads appear in place. */
export const AdminPhotoTile: FC<{ albumId: string; photo: AdminPhoto; position: number }> = ({
  albumId,
  photo: p,
  position,
}) => (
  <figure
    data-photo={p.id}
    draggable="true"
    class="group relative m-0 cursor-grab overflow-hidden rounded-lg border border-(--color-border) bg-(--color-bg-card) active:cursor-grabbing"
  >
    <a href={p.page} draggable="false" title={`Open ${p.filename}`}>
      <img
        src={p.thumb}
        alt={p.filename}
        draggable="false"
        loading="lazy"
        class="block aspect-[4/3] w-full bg-(--color-bg-sunken) object-cover"
      />
    </a>
    <span
      data-pos
      class="absolute top-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[0.68rem] text-white tabular-nums"
    >
      {position}
    </span>
    <form
      method="post"
      action={`/admin/albums/${albumId}/photos/${p.id}/delete`}
      onsubmit={`return confirm(${JSON.stringify(`Delete ${p.filename}? The original is removed too.`)})`}
      class="absolute top-1 right-1 pointer-fine:opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
    >
      <button
        type="submit"
        title="Delete photo"
        aria-label={`Delete ${p.filename}`}
        class="inline-flex size-10 pointer-fine:size-8 cursor-pointer items-center justify-center rounded-md bg-black/55 text-white hover:bg-(--color-danger)"
      >
        <TrashIcon size={14} />
      </button>
    </form>
    <figcaption class="px-2 py-1.5 text-[0.72rem] leading-tight text-(--color-text-muted)">
      <span class="block truncate font-mono text-(--color-text)">{p.filename}</span>
      <span class="block truncate">{p.taken ?? "No capture date"}</span>
      <span class="block truncate">
        {formatNumber(p.views)} views · {formatNumber(p.downloads)} downloads
      </span>
      <ItemTagsButton kind="photos" id={p.id} />
      <div class="mt-2 flex justify-between border-t border-border pt-1 group-only:hidden">
        <IconButton
          type="button"
          data-move="earlier"
          title="Move earlier"
          aria-label={`Move ${p.filename} earlier`}
          class="group-first:invisible"
        >
          <ChevronLeftIcon size={18} />
        </IconButton>
        <IconButton
          type="button"
          data-move="later"
          title="Move later"
          aria-label={`Move ${p.filename} later`}
          class="group-last:invisible"
        >
          <ChevronRightIcon size={18} />
        </IconButton>
      </div>
    </figcaption>
  </figure>
);

export const AlbumManage: FC<AlbumManageProps> = (p) => (
  <Layout title={`${p.values.title} · Albums`} authed active="albums">
    <PageHero
      eyebrow={`Album · /a/${p.slug}${p.expired ? " · expired" : ""}`}
      title={p.values.title}
      lede={`${p.photos.length} photo${p.photos.length === 1 ? "" : "s"} · ${formatSize(p.totalBytes)}`}
      cta={
        <>
          <ItemTagsButton kind="albums" id={p.id} />
          <LinkButton href={`/a/${p.slug}`}>
            <ArrowUpRightIcon /> Open album
          </LinkButton>
          <Button variant="ghost" class="copy-btn" data-clipboard-text={p.url}>
            <CopyIcon /> Copy link
          </Button>
          {p.photos.length > 0 && (
            <LinkButton variant="ghost" href={`/a/${p.slug}/download.zip`} download>
              <DownloadIcon /> Zip
            </LinkButton>
          )}
        </>
      }
    />

    <div class="mx-auto grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <section aria-labelledby="photos-heading" class="min-w-0">
        <Card class="mb-6 border-2 border-dashed p-6 text-center">
          <p class="m-0 font-display text-2xl">Add photos</p>
          <p class="mt-1 mb-4 text-sm text-(--color-text-muted)">
            Drop files or folders here. JPEG, PNG, WebP, AVIF and TIFF are supported.
          </p>
          <label class={`${cls.btn} ${cls.btnPrimary}`}>
            Choose photos
            <input
              id="photo-input"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff"
              class="sr-only"
            />
          </label>
          <div id="upload-status" class="mt-5 hidden text-left" aria-live="polite">
            <div class="mb-1.5 flex items-baseline justify-between flex-wrap gap-4 text-sm">
              <span id="upload-summary" class="font-medium" />
              <span
                id="upload-bytes"
                class="font-mono text-xs text-(--color-text-muted) tabular-nums"
              />
            </div>
            <div class="h-2 overflow-hidden rounded-full bg-(--color-bg-sunken)">
              <div
                id="upload-bar"
                class="h-full w-0 rounded-full bg-(--color-primary) transition-[width] duration-200"
              />
            </div>
            <ul id="upload-failed" class="mt-3 space-y-1 text-sm text-(--color-danger)" />
            <div id="upload-actions" class="mt-3 hidden gap-2">
              <button
                type="button"
                id="upload-retry"
                class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm}`}
              >
                Retry failed
              </button>
              <button
                type="button"
                onclick="location.reload()"
                class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm}`}
              >
                Refresh
              </button>
            </div>
          </div>
        </Card>

        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="photos-heading" class="m-0 font-display text-3xl tracking-tight">
            Photos
          </h2>
          <div class="flex flex-wrap items-center gap-3 text-sm text-(--color-text-muted)">
            <span id="order-status" role="status">
              {p.manualOrder ? "Custom order" : "Capture order"}
            </span>
            <form
              method="post"
              action={`/admin/albums/${p.id}/order/reset`}
              id="order-reset"
              class={p.manualOrder ? "" : "hidden"}
            >
              <button type="submit" class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm}`}>
                Back to capture order
              </button>
            </form>
          </div>
        </div>
        <div id="photo-grid" class="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2.5">
          {p.photos.map((ph, i) => (
            <AdminPhotoTile albumId={p.id} photo={ph} position={i + 1} />
          ))}
        </div>
        {p.photos.length === 0 && (
          <p id="photo-empty" class="py-10 text-center text-(--color-text-muted)">
            No photos yet.
          </p>
        )}
      </section>

      <aside class="min-w-0 space-y-4 lg:sticky lg:top-24">
        <Card class="p-4 sm:p-6">
          <form method="post" action={`/admin/albums/${p.id}`} class="space-y-4">
            {p.error && <FormError>{p.error}</FormError>}
            {p.saved && (
              <p role="status" class="text-sm text-(--color-success)">
                Saved.
              </p>
            )}
            <AlbumFields values={p.values} />
            <div class="flex justify-end">
              <Submit>Save details</Submit>
            </div>
          </form>
        </Card>
        <form
          method="post"
          action={`/admin/albums/${p.id}/delete`}
          onsubmit={`return confirm(${JSON.stringify(`Delete "${p.values.title}" and all ${p.photos.length} photos? This can't be undone.`)})`}
          class="text-right"
        >
          <button type="submit" class={`${cls.btn} ${cls.btnDanger} ${cls.btnSm}`}>
            <TrashIcon size={14} /> Delete album
          </button>
        </form>
      </aside>
    </div>

    <div
      id="dropzone"
      class="pointer-events-none fixed inset-0 z-[1000] hidden items-center justify-center bg-[color-mix(in_srgb,var(--color-primary)_75%,transparent)]"
    >
      <div class="rounded-3xl border-[3px] border-dashed border-white bg-[color-mix(in_srgb,var(--color-primary)_90%,black)] px-6 py-10 sm:px-24 sm:py-16 text-white shadow-[0_30px_80px_rgba(0,0,0,0.2)]">
        <span class="font-display text-5xl">Drop to upload</span>
      </div>
    </div>

    <ClipboardScript />
    <script dangerouslySetInnerHTML={{ __html: manageScript(p.id) }} />
  </Layout>
);

function manageScript(albumId: string) {
  return `
(() => {
  const UPLOAD_URL = ${JSON.stringify(`/admin/albums/${albumId}/photos`)};
  const ORDER_URL = ${JSON.stringify(`/admin/albums/${albumId}/order`)};
  const PARALLEL = 3;
  const OK_EXT = /\\.(jpe?g|png|webp|avif|tiff?)$/i;
  const $ = (id) => document.getElementById(id);
  const grid = $('photo-grid');

  // ── Upload queue: one photo per request, a few at a time ──
  const queue = [];
  const inflight = new Map();
  let active = 0, done = 0, total = 0, skipped = 0, bytesTotal = 0, bytesDone = 0;
  let failed = [];

  const fmt = (b) => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB';
  function render() {
    $('upload-status').classList.remove('hidden');
    let sent = bytesDone;
    for (const n of inflight.values()) sent += n;
    const left = queue.length + active;
    $('upload-summary').textContent =
      (left ? 'Uploading… ' + done + ' of ' + total + ' done' : 'Uploaded ' + done + ' of ' + total) +
      (failed.length ? ' · ' + failed.length + ' failed' : '') +
      (skipped ? ' · ' + skipped + ' skipped (not a supported image)' : '');
    $('upload-bytes').textContent = fmt(sent) + ' / ' + fmt(bytesTotal);
    $('upload-bar').style.width = (bytesTotal ? (sent / bytesTotal) * 100 : 0) + '%';
    const ul = $('upload-failed');
    ul.replaceChildren(...failed.map((f) => {
      const li = document.createElement('li');
      li.textContent = f.name + ' — ' + f.err;
      return li;
    }));
    const actions = $('upload-actions');
    actions.classList.toggle('hidden', !!left || !failed.length);
    actions.classList.toggle('flex', !left && !!failed.length);
  }

  function enqueue(files) {
    const picked = [...files].filter((f) => {
      const ok = OK_EXT.test(f.name) || /^image\\/(jpeg|png|webp|avif|tiff)$/.test(f.type);
      if (!ok) skipped++;
      return ok;
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const f of picked) { queue.push(f); total++; bytesTotal += f.size; }
    render();
    pump();
  }

  function pump() {
    while (active < PARALLEL && queue.length) {
      const file = queue.shift();
      active++;
      upload(file).then((err) => {
        active--;
        if (err) failed.push({ file, name: file.name, err }); else done++;
        render();
        if (!active && !queue.length && !failed.length) {
          $('upload-summary').textContent = 'All ' + done + ' uploaded. Refreshing…';
          location.reload();
        } else pump();
      });
    }
  }

  function upload(file) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', UPLOAD_URL);
      xhr.upload.onprogress = (e) => { inflight.set(file, e.loaded); render(); };
      xhr.onload = () => {
        inflight.delete(file);
        if (xhr.status === 201) {
          bytesDone += file.size;
          $('photo-empty')?.remove();
          grid.insertAdjacentHTML('beforeend', xhr.responseText);
          renumber();
          resolve(null);
        } else resolve(xhr.responseText.slice(0, 200) || 'HTTP ' + xhr.status);
      };
      xhr.onerror = () => { inflight.delete(file); resolve('network error'); };
      const fd = new FormData();
      fd.append('file', file);
      xhr.send(fd);
    });
  }

  $('upload-retry').addEventListener('click', () => {
    const again = failed.map((f) => f.file);
    failed = [];
    for (const f of again) { queue.push(f); }
    render();
    pump();
  });
  $('photo-input').addEventListener('change', (e) => { enqueue(e.target.files); e.target.value = ''; });
  addEventListener('beforeunload', (e) => { if (active || queue.length) e.preventDefault(); });

  // Folders dropped from Finder arrive as directory entries; walk them for files.
  async function dropped(dt) {
    const entries = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return [...dt.files];
    const out = [];
    const walk = async (entry) => {
      if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
      else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch.length) break;
          for (const e of batch) await walk(e);
        }
      }
    };
    for (const e of entries) await walk(e);
    return out;
  }

  // ── Whole-page file drop (ignored while reordering tiles) ──
  const dz = $('dropzone');
  let depth = 0, dragTile = null;
  const hasFiles = (e) => !dragTile && [...(e.dataTransfer?.types || [])].includes('Files');
  const show = (on) => { dz.classList.toggle('hidden', !on); dz.classList.toggle('flex', on); };
  addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; show(true); } });
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('dragleave', (e) => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) show(false); } });
  addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    show(false);
    enqueue(await dropped(e.dataTransfer));
  });

  // ── Drag to reorder ──
  const ids = () => [...grid.querySelectorAll('[data-photo]')].map((el) => el.dataset.photo);
  const renumber = () => grid.querySelectorAll('[data-pos]').forEach((el, i) => { el.textContent = i + 1; });
  let before = '';
  let saving = false;
  grid.addEventListener('click', (e) => {
    const button = e.target.closest('[data-move]');
    if (!button || saving) return;
    const tile = button.closest('[data-photo]');
    const earlier = button.dataset.move === 'earlier';
    const neighbor = earlier ? tile.previousElementSibling : tile.nextElementSibling;
    if (!neighbor) return;
    grid.insertBefore(tile, earlier ? neighbor : neighbor.nextElementSibling);
    const atEnd = earlier ? !tile.previousElementSibling : !tile.nextElementSibling;
    const opposite = earlier ? '[data-move="later"]' : '[data-move="earlier"]';
    (atEnd ? tile.querySelector(opposite) : button).focus();
    saveOrder();
  });
  grid.addEventListener('dragstart', (e) => {
    const tile = e.target.closest?.('[data-photo]');
    if (!tile || saving) { e.preventDefault(); return; }
    dragTile = tile;
    before = ids().join();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-shareit-photo', tile.dataset.photo);
    requestAnimationFrame(() => tile.classList.add('opacity-40'));
  });
  grid.addEventListener('dragover', (e) => {
    if (!dragTile) return;
    e.preventDefault();
    const over = e.target.closest?.('[data-photo]');
    if (!over || over === dragTile) return;
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(dragTile, e.clientX > r.left + r.width / 2 ? over.nextSibling : over);
  });
  grid.addEventListener('drop', (e) => { if (dragTile) e.preventDefault(); });
  grid.addEventListener('dragend', () => {
    if (!dragTile) return;
    dragTile.classList.remove('opacity-40');
    dragTile = null;
    if (ids().join() !== before) saveOrder();
  });

  async function saveOrder() {
    saving = true;
    renumber();
    const status = $('order-status');
    status.textContent = 'Saving order…';
    try {
      const res = await fetch(ORDER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: ids() }),
      });
      if (!res.ok) throw new Error();
      status.textContent = 'Custom order saved';
      $('order-reset').classList.remove('hidden');
    } catch {
      status.textContent = 'Couldn’t save the order. Refresh and try again.';
    } finally {
      saving = false;
    }
  }
})();
`;
}
