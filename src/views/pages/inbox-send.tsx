import type { FC } from "hono/jsx";
import { Brand } from "@/components/brand-mark";
import { Button } from "@/components/button";
import { CheckIcon, InboxIcon } from "@/components/icons";
import { Label } from "@/components/label";
import { LinkButton } from "@/components/link-button";
import { Textarea } from "@/components/textarea";
import { Layout } from "@/views/layout";

type Props = {
  ok?: boolean;
  error?: string | null;
  maxBytes: number;
};

export const InboxSend: FC<Props> = ({ ok, error, maxBytes }) => (
  <Layout title="Inbox" scenic>
    <div class="mx-auto my-auto flex w-full max-w-[32rem] flex-col items-center gap-6 py-8 sm:pb-[10svh]">
      <Brand />
      {ok ? <Success /> : <SendForm error={error} maxBytes={maxBytes} />}
    </div>
  </Layout>
);

const Success: FC = () => (
  <div class="w-full rounded-3xl border border-text/10 bg-white px-8 py-12 text-center shadow-xl shadow-text/10">
    <span class="inline-flex h-14 w-14 items-center justify-center rounded-full bg-(--color-primary) text-white">
      <CheckIcon size={28} />
    </span>
    <h1 class="mt-5 font-display text-3xl leading-tight tracking-tight">Got it.</h1>
    <p class="mt-2 text-(--color-text-muted)">Your file is in Mike’s inbox.</p>
    <LinkButton href="/inbox" class="mt-7">
      Send another file
    </LinkButton>
  </div>
);

const SendForm: FC<{ error?: string | null; maxBytes: number }> = ({ error, maxBytes }) => (
  <div class="w-full rounded-3xl border border-text/10 bg-white p-5 shadow-xl shadow-text/10 sm:p-8">
    <div class="mb-6 text-center">
      <h1 class="font-display text-[clamp(2rem,6vw,2.7rem)] leading-tight tracking-[-.05em]">
        Send Mike <em class="text-primary">a file.</em>
      </h1>
      <p class="mt-1 text-sm text-text-muted">Only Mike can see it. Up to {formatMb(maxBytes)}.</p>
    </div>

    {error && (
      <div class="mb-4 rounded-lg border border-(--color-danger) bg-[color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-4 py-3 text-sm text-(--color-danger)">
        {error}
      </div>
    )}

    <form id="inbox-form" method="post" action="/inbox" enctype="multipart/form-data">
      <label
        id="dropzone"
        for="file"
        class="flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-primary/35 bg-primary-light/60 text-primary px-4 py-6 text-center transition-colors hover:border-(--color-primary) hover:bg-[color-mix(in_srgb,var(--color-primary)_5%,transparent)]"
      >
        <InboxIcon size={28} />
        <span class="mt-3 block font-semibold leading-tight">
          Drop a file here or choose a file
        </span>
        <span
          id="dropzone-file"
          class="mt-1 block max-w-full truncate font-mono text-[13px] text-(--color-text-soft)"
        >
          No file selected
        </span>
      </label>
      <input id="file" type="file" name="file" required class="sr-only" />

      <div class="mt-5">
        <Label for="note">Note (optional)</Label>
        <Textarea
          id="note"
          class="font-sans!"
          name="note"
          rows={2}
          maxlength={500}
          placeholder="Anything you'd like to say about it?"
        />
      </div>

      <div class="mt-5 flex items-center justify-end gap-3">
        <Button type="submit" full>
          Send file
        </Button>
      </div>
    </form>

    <script
      dangerouslySetInnerHTML={{
        __html: `
          const input = document.getElementById('file');
          const label = document.getElementById('dropzone');
          const name = document.getElementById('dropzone-file');
          const form = document.getElementById('inbox-form');
          const MAX = ${maxBytes};

          function show(file) {
            if (!file) {
              name.textContent = 'No file selected';
              return;
            }
            const kb = file.size / 1024;
            const sz = kb < 1024 ? kb.toFixed(1) + ' KB' : (kb/1024).toFixed(2) + ' MB';
            name.textContent = file.name + ' · ' + sz;
            if (file.size > MAX) {
              name.textContent += ' · too large';
            }
          }

          input.addEventListener('change', () => show(input.files?.[0]));

          const has = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
          let active = false;
          const on = () => { active = true; label.classList.add('border-(--color-primary)','bg-[color-mix(in_srgb,var(--color-primary)_8%,transparent)]'); };
          const off = () => { active = false; label.classList.remove('border-(--color-primary)','bg-[color-mix(in_srgb,var(--color-primary)_8%,transparent)]'); };

          ['dragenter','dragover'].forEach(ev => label.addEventListener(ev, (e) => {
            if (!has(e)) return;
            e.preventDefault();
            on();
          }));
          ['dragleave','dragend'].forEach(ev => label.addEventListener(ev, off));
          label.addEventListener('drop', (e) => {
            if (!has(e)) return;
            e.preventDefault();
            off();
            const f = e.dataTransfer.files?.[0];
            if (!f) return;
            const dt = new DataTransfer();
            dt.items.add(f);
            input.files = dt.files;
            show(f);
          });

          form.addEventListener('submit', (e) => {
            const f = input.files?.[0];
            if (!f) { e.preventDefault(); return; }
            if (f.size > MAX) { e.preventDefault(); alert('That file is larger than ' + (MAX/1024/1024).toFixed(0) + ' MB.'); }
          });
        `,
      }}
    />
  </div>
);

function formatMb(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}
