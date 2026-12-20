import type { FC } from "hono/jsx";

import { cls } from "@/components/cls";
import { FormPage, Submit } from "@/components/form-page";
import { Input } from "@/components/input";
import { DraftLabel } from "@/components/draft-label";
import { snippetExcerptLimit } from "@/lib/snippet-suggestions";
import { staticUrl } from "@/lib/static-url";
import { LinkButton } from "@/components/link-button";
import { Textarea } from "@/components/textarea";

const editorSrc = await staticUrl("snippet-editor.js");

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
      <div>
        <span class={cls.label}>Files</span>
        <div id="files" class="space-y-3">
          <SnippetFileInput index={0} />
        </div>
        <button
          type="button"
          id="add-snippet-file"
          class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm} mt-3`}
        >
          + Add another file
        </button>
      </div>

      <div>
        <button
          type="button"
          id="suggest-snippet"
          data-excerpt-limit={snippetExcerptLimit}
          hidden
          class={`${cls.btn} ${cls.btnGhost} ${cls.btnSm}`}
        >
          Suggest with AI
        </button>
        <span class={cls.help} id="snippet-status" role="status"></span>
      </div>
      <div>
        <DraftLabel field="title" label="Title" />
        <Input id="title" name="title" placeholder="My snippet" />
      </div>
      <div>
        <DraftLabel field="description" label="Description" />
        <Textarea
          id="description"
          name="description"
          rows={3}
          placeholder="A short note about what this is for."
          class="!font-sans !text-sm !leading-normal"
        />
      </div>
      <div>
        <DraftLabel field="slug" label="Custom slug" />
        <Input id="slug" name="slug" placeholder="my-snippet" />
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
      <script src={editorSrc} defer />
    </form>
  </FormPage>
);
