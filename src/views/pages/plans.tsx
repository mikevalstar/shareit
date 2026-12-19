import type { FC } from "hono/jsx";
import { Button } from "@/components/button";
import { ClipboardScript } from "@/components/clipboard-script";
import { FormError } from "@/components/form-page";
import { IconButton } from "@/components/icon-button";
import {
  ArrowUpRightIcon,
  CopyIcon,
  DatabaseIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  RotateIcon,
  TrashIcon,
} from "@/components/icons";
import { Input } from "@/components/input";
import { ShareThumbnail } from "@/components/share-thumbnail";
import { Label } from "@/components/label";
import { LinkButton } from "@/components/link-button";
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
import { fullUrl } from "@/lib/config";
import { formatSize, timeAgo } from "@/lib/format";
import { Layout } from "@/views/layout";

export type PlanRow = {
  id: string;
  slug: string;
  title: string;
  size: number;
  passwordProtected: boolean;
  dynamic: boolean;
  createdAt: Date;
  updatedAt: Date;
  views: number;
  spark: number[];
};

export const Plans: FC<{
  rows: PlanRow[];
  uploadKey: string;
  maxBytes: number;
  now: Date;
  meta: PageMetaView;
}> = ({ rows, uploadKey, maxBytes, now, meta }) => (
  <Layout title="Plans" authed active="plans">
    <PageHero
      title="Plans"
      lede="Publish HTML from your shell and keep the same link as you make changes."
    />

    <CreateBar>
      <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div class="min-w-0">
          <div class="mb-1.5 text-sm font-semibold text-(--color-text)">Share key</div>
          <div class="flex items-center gap-2">
            <Input
              id="plan-upload-key"
              type="password"
              value={uploadKey}
              readonly
              autocomplete="off"
              spellcheck="false"
              class="min-w-0 font-mono"
              aria-label="Share key"
            />
            {/* Hidden by default so the page can be screenshotted without leaking the key. */}
            <IconButton
              type="button"
              class="group h-10 w-10 shrink-0"
              aria-pressed="false"
              title="Show or hide share key"
              aria-label="Show share key"
              onclick="const i=document.getElementById('plan-upload-key');const show=i.type==='password';i.type=show?'text':'password';this.setAttribute('aria-pressed',String(show))"
            >
              <span class="flex group-aria-pressed:hidden">
                <EyeIcon />
              </span>
              <span class="hidden group-aria-pressed:flex">
                <EyeOffIcon />
              </span>
            </IconButton>
            <IconButton
              type="button"
              class="copy-btn h-10 w-10 shrink-0"
              data-clipboard-text={uploadKey}
              title="Copy share key"
              aria-label="Copy share key"
            >
              <CopyIcon />
            </IconButton>
          </div>
          <p class="mt-2 text-[13px] text-(--color-text-soft)">
            Set <code class="font-mono text-code-inline-text">SHAREIT_KEY</code> in your agent’s
            environment. Send it in the{" "}
            <code class="font-mono text-code-inline-text">X-Share-Key</code> header for all sharing
            APIs. HTML plans up to {formatSize(maxBytes)}.{" "}
            <a class="text-primary underline underline-offset-2" href="/llms.txt">
              API guide
            </a>
          </p>
        </div>
        <form
          method="post"
          action="/admin/plans/key/regenerate"
          onsubmit="return confirm('Regenerate the share key? All API clients using the current key will stop working.')"
        >
          <Button type="submit" variant="ghost">
            <RotateIcon /> Regenerate
          </Button>
        </form>
      </div>
    </CreateBar>
    <ShareList>
      <ShareListHead title="Published plans" count={meta.total} noun="plan" matching={meta.q}>
        <PanelSearch basePath="/admin/plans" q={meta.q} placeholder="Search title or URL…" />
      </ShareListHead>

      {rows.map((row) => {
        const url = fullUrl("plan", row.slug);
        return (
          <ShareRow
            badge={<ShareThumbnail kind="plan" id={row.id} href={`/p/${row.slug}.html`} />}
            body={
              <RowBody
                href={`/p/${row.slug}.html`}
                title={row.title}
                label={row.title}
                prefix="/p/"
                slug={`${row.slug}.html`}
              />
            }
            meta={formatSize(row.size)}
            spark={<Sparkline values={row.spark} />}
            views={<RowViews count={row.views} />}
            time={<RowTime date={row.updatedAt} now={now} />}
            actions={
              <>
                <DynamicControl row={row} />
                <PasswordControl row={row} />
                <IconButton
                  type="button"
                  class="copy-btn"
                  data-clipboard-text={url}
                  title="Copy full URL"
                  aria-label="Copy full URL"
                >
                  <CopyIcon />
                </IconButton>
                <IconButton as="a" href={`/p/${row.slug}.html`} title="Open" aria-label="Open">
                  <ArrowUpRightIcon />
                </IconButton>
                <form
                  method="post"
                  action={`/admin/plans/${row.id}/delete`}
                  onsubmit={`return confirm(${JSON.stringify(`Delete “${row.title}” permanently? Its public URL will stop working.`)})`}
                >
                  <IconButton
                    type="submit"
                    class="text-(--color-danger) hover:!border-(--color-danger)"
                    title="Delete permanently"
                    aria-label={`Delete ${row.title} permanently`}
                  >
                    <TrashIcon />
                  </IconButton>
                </form>
              </>
            }
          />
        );
      })}

      {rows.length === 0 && (
        <EmptyState title={meta.q ? "No matches" : "No plans yet"}>
          {meta.q
            ? "Try a different search term, or clear the filter."
            : "Use the share key above to push your first HTML plan."}
        </EmptyState>
      )}
      <Pagination meta={meta} />
    </ShareList>
    <ClipboardScript />
  </Layout>
);

const DynamicControl: FC<{ row: PlanRow }> = ({ row }) => (
  <>
    <form method="post" action={`/admin/plans/${row.id}/dynamic`}>
      <input type="hidden" name="dynamic" value={row.dynamic ? "" : "on"} />
      <Button
        type="submit"
        size="sm"
        variant="ghost"
        aria-pressed={String(row.dynamic)}
        title={
          row.dynamic
            ? "Stop injecting the data runtime (stored data is kept)"
            : "Enable shared data for all viewers. Dynamic pages must bundle scripts, styles and media locally."
        }
      >
        <DatabaseIcon size={15} /> {row.dynamic ? "Dynamic" : "Static"}
      </Button>
    </form>
    <IconButton
      as="a"
      href={`/admin/plans/${row.id}/data`}
      title="View data"
      aria-label={`View data of ${row.title}`}
    >
      <DatabaseIcon />
    </IconButton>
  </>
);

const PasswordControl: FC<{ row: PlanRow }> = ({ row }) => {
  const action = row.passwordProtected ? "Change password" : "Add password";
  const input = `password-${row.id}`;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        title={action}
        aria-label={`${action} for ${row.title}`}
        onclick="this.nextElementSibling.showModal()"
      >
        <LockIcon size={15} /> {row.passwordProtected ? "Protected" : "Add password"}
      </Button>
      <dialog
        aria-labelledby={`title-${row.id}`}
        class="m-auto w-[min(92vw,26rem)] rounded-3xl bg-white p-6 text-text shadow-xl backdrop:bg-black/40"
        onclose="this.querySelector('form').reset();this.querySelector('input').type='password'"
      >
        <h2 id={`title-${row.id}`} class="font-display text-3xl">
          {action}
        </h2>
        <p class="mt-1 mb-5 truncate text-sm text-text-muted">{row.title}</p>
        <form method="post" action={`/admin/plans/${row.id}/password`}>
          <Label for={input}>New password</Label>
          <div class="flex items-center gap-1">
            <Input
              type="password"
              name="password"
              id={input}
              autocomplete="new-password"
              required
              maxlength="256"
              pattern=".*\S.*"
              class="min-w-0 font-mono"
            />
            <IconButton
              type="button"
              title="Show or hide password"
              aria-label="Show or hide password"
              onclick="const i=this.form.elements.password;i.type=i.type==='password'?'text':'password'"
            >
              <EyeIcon />
            </IconButton>
            <IconButton
              type="button"
              class="copy-btn"
              data-clipboard-target={`#${input}`}
              title="Copy password"
              aria-label="Copy password"
            >
              <CopyIcon />
            </IconButton>
          </div>
          <Button
            variant="ghost"
            size="sm"
            class="mt-2"
            onclick="const i=this.form.elements.password;i.value=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');i.type='text';i.select()"
          >
            <RotateIcon /> Generate
          </Button>
          <p class="my-4 text-sm text-text-muted">
            Copy the password before saving. You won’t be able to view it again.{" "}
            {row.passwordProtected && "Everyone will need the new password to reopen this plan."}
          </p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" onclick="this.closest('dialog').close()">
              Cancel
            </Button>
            <Button type="submit">Save password</Button>
          </div>
          {row.passwordProtected && (
            <Button
              variant="ghost"
              class="mt-3 text-danger"
              type="submit"
              name="remove"
              value="yes"
              formnovalidate
              onclick="return confirm('Allow anyone with the link to open this plan?')"
            >
              Remove password
            </Button>
          )}
        </form>
      </dialog>
    </>
  );
};

export const PlanGate: FC<{ path: string; error?: boolean }> = ({ path, error }) => (
  <Layout title="Protected plan" scenic>
    <form
      method="post"
      action={path}
      class="mx-auto my-auto w-full max-w-[26rem] space-y-5 rounded-3xl border border-text/10 bg-white p-7 shadow-xl shadow-text/10"
    >
      <h1 class="font-display text-4xl">Protected plan</h1>
      <div>
        <Label for="password">Plan password</Label>
        <Input
          id="password"
          type="password"
          name="password"
          autocomplete="current-password"
          maxlength="256"
          autofocus
          required
        />
      </div>
      {error && <FormError>Incorrect password. Try again.</FormError>}
      <Button type="submit" full>
        Open plan
      </Button>
    </form>
  </Layout>
);

type PlanDoc = { path: string; data: string; size: number; updatedAt: Date };

/* Read-only on purpose: the page's own code owns the data; the admin can only look or wipe. */
export const PlanData: FC<{
  plan: { id: string; slug: string; title: string; dynamic: boolean };
  docs: PlanDoc[];
  total: number;
  used: number;
  meta: PageMetaView;
  maxBytes: number;
}> = ({ plan, docs, total, used, meta, maxBytes }) => {
  const now = new Date();
  return (
    <Layout title={`Data · ${plan.title}`} authed active="plans">
      <PageHero
        eyebrow="Plan data"
        title={plan.title}
        lede={`${total} ${total === 1 ? "document" : "documents"} · ${formatSize(used)} of ${formatSize(maxBytes)}${plan.dynamic ? "" : " · runtime off"}`}
        cta={
          <div class="flex flex-wrap gap-2">
            <LinkButton href="/admin/plans" variant="ghost">
              All plans
            </LinkButton>
            <LinkButton href={`/p/${plan.slug}.html`} variant="ghost">
              <ArrowUpRightIcon /> Open
            </LinkButton>
            {total > 0 && (
              <form
                method="post"
                action={`/admin/plans/${plan.id}/data/wipe`}
                onsubmit={`return confirm(${JSON.stringify(`Delete all ${total} documents of “${plan.title}”? This cannot be undone.`)})`}
              >
                <Button type="submit" variant="danger">
                  <TrashIcon /> Wipe data
                </Button>
              </form>
            )}
          </div>
        }
      />
      {docs.length === 0 ? (
        <ShareList>
          <EmptyState title={total ? "No documents on this page" : "No data yet"}>
            {total ? (
              <LinkButton href={meta.basePath} variant="ghost">
                Go to the first page
              </LinkButton>
            ) : plan.dynamic ? (
              "Documents appear here when the plan saves data."
            ) : (
              "Enable dynamic mode to let this plan save data."
            )}
          </EmptyState>
        </ShareList>
      ) : (
        <div class="space-y-3">
          {docs.map((doc) => (
            <details class="rounded-2xl border border-text/10 bg-white" open={docs.length <= 20}>
              <summary class="flex cursor-pointer flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3">
                <code class="min-w-0 break-all font-mono text-sm font-semibold">{doc.path}</code>
                <span class="ml-auto text-xs text-text-muted">
                  {formatSize(doc.size)} · {timeAgo(doc.updatedAt, now)}
                </span>
              </summary>
              <pre class="border-t border-text/10 px-5 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-all">
                {/* Indenting deeply nested arrays can multiply the size of a large response. */}
                {doc.data.length > 8192 ? doc.data : JSON.stringify(JSON.parse(doc.data), null, 2)}
              </pre>
            </details>
          ))}
          <Pagination meta={meta} />
        </div>
      )}
    </Layout>
  );
};
