import type { FC } from "hono/jsx";
import { ChartColumn, Check, Send, Users } from "lucide-static";
import { ClipboardScript } from "@/components/clipboard-script";
import { cls } from "@/components/cls";
import { Icon, PencilIcon } from "@/components/icons";
import { ShareMasthead } from "@/components/share-masthead";

import { formatNumber, timeUntil } from "@/lib/format";
import { Layout, type OgMeta } from "@/views/layout";

export type PollOptionView = {
  id: string;
  html: string;
  count: number;
  mine: boolean;
};

export type PollViewProps = {
  slug: string;
  title: string;
  descriptionHtml: string | null;
  multi: boolean;
  closesAt: Date | null;
  now: Date;
  options: PollOptionView[];
  voterCount: number;
  voterName: string | null;
  voted: boolean;
  admin: { id: string } | null;
  og: OgMeta;
};

export const PollView: FC<PollViewProps> = (p) => {
  const closed = !!p.closesAt && p.closesAt <= p.now;
  const hasVoted = p.options.some((o) => o.mine);
  return (
    <Layout title={p.title} authed={!!p.admin} active="polls" og={p.og} fullBleed>
      <div class="min-h-svh bg-linear-to-b from-[#fffaf2] to-paper max-lg:to-35% lg:bg-fixed">
        <ShareMasthead
          scene="lake"
          kicker="Poll"
          title={p.title}
          authed={!!p.admin}
          url={p.og.url}
          actions={
            p.admin && (
              <>
                <a
                  href={`/admin/polls/${p.admin.id}/results`}
                  class="inline-flex items-center gap-2 py-3 text-sm font-semibold hover:text-primary"
                >
                  <Icon svg={ChartColumn} /> Results
                </a>
                <a
                  href={`/admin/polls/${p.admin.id}/edit`}
                  class="inline-flex items-center gap-2 px-2 py-3 text-sm font-semibold hover:text-primary"
                >
                  <PencilIcon /> Edit
                </a>
              </>
            )
          }
        >
          <div class="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-medium text-text-muted sm:text-base">
            <span class="inline-flex items-center gap-2">
              <Icon svg={Users} size={18} />
              <span data-voters>{votedLabel(p.voterCount)}</span>
            </span>
            <span class="inline-flex items-center gap-2">
              <span class={`size-2 rounded-full ${closed ? "bg-text-muted" : "bg-success"}`} />
              {pollStatus(p.closesAt, p.now)}
            </span>
          </div>
        </ShareMasthead>
        <div class="relative mx-auto max-w-[42rem] px-3 pb-12 sm:px-6 max-lg:-mt-3">
          <section class="rounded-3xl border border-text/10 bg-white p-5 shadow-[0_15px_60px_-20px_#09225740] sm:p-7">
            {p.voted && !closed && (
              <p
                role="status"
                class="mb-5 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-success"
              >
                <Icon svg={Check} />
                {hasVoted
                  ? "Vote saved. You can change it until the poll closes."
                  : "Vote withdrawn."}
              </p>
            )}
            {p.descriptionHtml && (
              <div
                class={`mb-6 text-base leading-relaxed text-text-muted ${cls.prose}`}
                dangerouslySetInnerHTML={{ __html: p.descriptionHtml }}
              />
            )}
            <form method="post" action={`/poll/${p.slug}`}>
              <fieldset class="space-y-2.5" disabled={closed}>
                <legend class="mb-4 text-lg font-bold tracking-tight">
                  {closed ? "Final results" : p.multi ? "Choose all that apply" : "Choose one"}
                </legend>
                {p.options.map((o) => (
                  <OptionRow option={o} multi={p.multi} total={p.voterCount} closed={closed} />
                ))}
              </fieldset>
              {!closed && (
                <div class="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-end">
                  <div class="min-w-0 flex-1">
                    <label class={cls.label} for="voter-name">
                      Your name
                    </label>
                    <input
                      id="voter-name"
                      name="name"
                      required
                      maxlength={60}
                      autocomplete="name"
                      value={p.voterName ?? ""}
                      placeholder="Enter your name"
                      class={`${cls.input} min-h-12!`}
                    />
                  </div>
                  <button
                    type="submit"
                    class="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-full bg-primary px-6 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover"
                  >
                    {hasVoted ? "Update vote" : "Vote"} <Icon svg={Send} size={17} />
                  </button>
                </div>
              )}
            </form>
          </section>
        </div>
      </div>
      <ClipboardScript />
      {!closed && (
        <script dangerouslySetInnerHTML={{ __html: liveTally(`/poll/${p.slug}/tally.json`) }} />
      )}
    </Layout>
  );
};

const OptionRow: FC<{ option: PollOptionView; multi: boolean; total: number; closed: boolean }> = ({
  option: o,
  multi,
  total,
  closed,
}) => {
  const pct = total ? Math.round((o.count / total) * 100) : 0;
  const Row = closed ? "div" : "label";
  return (
    <Row
      data-option={o.id}
      class={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-2xl border px-3.5 py-3 transition-colors sm:px-5 ${closed ? "border-border" : "cursor-pointer border-border hover:border-primary/50 has-checked:border-primary has-checked:bg-primary-light/40 has-focus-visible:ring-2 has-focus-visible:ring-primary"}`}
    >
      {!closed && (
        <input
          type={multi ? "checkbox" : "radio"}
          name="option"
          value={o.id}
          checked={o.mine}
          class="size-5 cursor-pointer accent-primary"
        />
      )}
      <span
        class={`min-w-0 font-semibold ${closed ? "col-span-2" : ""} ${cls.prose}`}
        dangerouslySetInnerHTML={{ __html: o.html }}
      />
      <span class="flex flex-wrap items-center justify-end gap-2 text-sm font-semibold tabular-nums">
        {o.mine && (
          <span class="rounded-full bg-primary-light px-2 py-0.5 text-xs text-primary">You</span>
        )}
        <span data-pct>{pct}%</span>
      </span>
      <span class="col-span-full flex items-center gap-4">
        <span aria-hidden="true" class="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e9edf5]">
          <span
            data-bar
            class="block h-full rounded-full bg-primary transition-[width] duration-300"
            style={`width:${pct}%`}
          />
        </span>
        <span class="text-xs font-medium tabular-nums text-text-muted">
          <span data-count>{o.count}</span>{" "}
          <span data-unit>{o.count === 1 ? "vote" : "votes"}</span>
        </span>
      </span>
    </Row>
  );
};

const votedLabel = (n: number) => `${formatNumber(n)} ${n === 1 ? "person" : "people"} voted`;

/* Patches counts, bars and the voter line in place every 30s — never the form,
   so a half-filled ballot survives. Reads tally.json, which isn't tracked as a view. */
const liveTally = (url: string) => `
  const refreshTally = async () => {
    if (document.hidden) return;
    try {
      const res = await fetch(${JSON.stringify(url)}, { cache: 'no-store' });
      if (!res.ok) return;
      const { voters, counts } = await res.json();
      const voted = document.querySelector('[data-voters]');
      if (voted) voted.textContent = voters.toLocaleString('en-US') + (voters === 1 ? ' person' : ' people') + ' voted';
      document.querySelectorAll('[data-option]').forEach((row) => {
        const n = counts[row.dataset.option] ?? 0;
        const pct = voters ? Math.round((n / voters) * 100) : 0;
        row.querySelector('[data-count]').textContent = String(n);
        row.querySelector('[data-unit]').textContent = n === 1 ? 'vote' : 'votes';
        row.querySelector('[data-pct]').textContent = pct + '%';
        row.querySelector('[data-bar]').style.width = pct + '%';
      });
    } catch {}
  };
  setInterval(refreshTally, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshTally(); });
`;

export function pollStatus(closesAt: Date | null, now: Date): string {
  if (!closesAt) return "Open";
  if (closesAt <= now) return "Closed";
  return `Closes ${timeUntil(closesAt, now)}`;
}
