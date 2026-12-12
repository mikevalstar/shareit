import type { FC } from "hono/jsx";

import { cls } from "@/components/cls";
import { Field, FormPage, Submit } from "@/components/form-page";
import { Input } from "@/components/input";
import { Label } from "@/components/label";
import { LinkButton } from "@/components/link-button";
import { Textarea } from "@/components/textarea";

const SnippetFileInput: FC<{ index: number }> = ({ index }) => (
  <div class="space-y-2 border-t border-border pt-3">
    <div class="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr] gap-2">
      <Input
        name={`files[${index}][filename]`}
        aria-label="File name"
        placeholder="filename.ext"
        class="font-mono"
      />
      <Input
        name={`files[${index}][language]`}
        aria-label="Language"
        placeholder="Language (auto if blank)"
      />
    </div>
    <Textarea
      name={`files[${index}][content]`}
      rows={10}
      aria-label="Code"
      placeholder="Paste code…"
    />
  </div>
);

export const NewSnippet: FC = () => (
  <FormPage
    title="New snippet"
    active="snippets"
    eyebrow="Create · Snippets"
    lede="Paste code from one or more files."
    wide
  >
    <form method="post" action="/admin/new/snippet" class="space-y-5">
      <Field label="Title (optional)" name="title" placeholder="My snippet" />
      <div>
        <Label for="description">Description (optional)</Label>
        <Textarea
          id="description"
          name="description"
          rows={3}
          placeholder="A short note about what this is for."
          class="!font-sans !text-sm !leading-normal"
        />
      </div>
      <Field label="Custom slug (optional)" name="slug" placeholder="my-snippet" />

      <div>
        <span class={cls.label}>Files</span>
        <div id="files" class="space-y-3">
          <SnippetFileInput index={0} />
        </div>
        <button
          type="button"
          onclick="addSnippetFile()"
          class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm} mt-3`}
        >
          + Add another file
        </button>
      </div>

      <div class="flex items-center justify-end gap-3 pt-2">
        <LinkButton href="/admin/snippets" variant="ghost">
          Cancel
        </LinkButton>
        <Submit>Create snippet</Submit>
      </div>

      <template id="snippet-template">
        <SnippetFileInput index={0} />
      </template>
      <script
        dangerouslySetInnerHTML={{
          __html: `
            function addSnippetFile() {
              const files = document.getElementById('files');
              const next = document.getElementById('snippet-template').content.cloneNode(true);
              for (const field of next.querySelectorAll('[name]')) {
                field.name = field.name.replace('[0]', '[' + files.childElementCount + ']');
              }
              const filename = next.querySelector('input');
              files.append(next);
              filename.focus();
            }
          `,
        }}
      />
    </form>
  </FormPage>
);
