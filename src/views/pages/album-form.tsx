import type { FC } from "hono/jsx";
import { FormError, FormPage, Submit } from "@/components/form-page";
import { Help } from "@/components/help";
import { Input } from "@/components/input";
import { Label } from "@/components/label";
import { LinkButton } from "@/components/link-button";
import { Textarea } from "@/components/textarea";

export type AlbumFormValues = {
  title: string;
  description: string;
  slug: string;
  expiresAt: Date | null;
};

/* Shared by the create page and the details card on the manage page. */
export const AlbumFields: FC<{ values: AlbumFormValues }> = ({ values: v }) => (
  <>
    <div>
      <Label for="title">Title</Label>
      <Input
        id="title"
        name="title"
        required
        maxlength={200}
        value={v.title}
        placeholder="Fall colours"
      />
    </div>
    <div>
      <Label for="description">Description (optional)</Label>
      <Textarea
        id="description"
        name="description"
        rows={3}
        placeholder="Where, when, what you shot with. Markdown or HTML."
        class="!font-sans !text-sm !leading-normal"
      >
        {v.description}
      </Textarea>
    </div>
    <div>
      <Label for="slug">Custom slug (optional)</Label>
      <Input id="slug" name="slug" value={v.slug} placeholder="fall-2026" class="font-mono" />
      <Help>Shared as /a/&lt;slug&gt;.</Help>
    </div>
    <div>
      <Label for="expiresAtLocal">Expires at (optional)</Label>
      <Input
        id="expiresAtLocal"
        type="datetime-local"
        data-expires-at={v.expiresAt?.toISOString()}
      />
      <input type="hidden" name="expiresAt" id="expiresAt" />
      <Help>Leave empty to keep it up until you expire it by hand.</Help>
    </div>
    <script
      dangerouslySetInnerHTML={{
        __html: `
          (() => {
            // datetime-local has no zone: convert the stored instant to local wall time and back.
            const el = document.getElementById('expiresAtLocal');
            if (el.dataset.expiresAt) {
              const d = new Date(el.dataset.expiresAt);
              el.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
            }
            el.form.addEventListener('submit', () => {
              document.getElementById('expiresAt').value = el.value ? new Date(el.value).toISOString() : '';
            });
          })();
        `,
      }}
    />
  </>
);

export const AlbumForm: FC<{ values: AlbumFormValues; error?: string }> = ({ values, error }) => (
  <FormPage
    title="New album"
    active="albums"
    eyebrow="Create · Albums"
    lede="Name it, then drop your photos on the next page."
  >
    <form method="post" action="/admin/new/album" class="space-y-5">
      {error && <FormError>{error}</FormError>}
      <AlbumFields values={values} />
      <div class="flex items-center justify-end gap-3 pt-2">
        <LinkButton href="/admin/albums" variant="ghost">
          Cancel
        </LinkButton>
        <Submit>Create album</Submit>
      </div>
    </form>
  </FormPage>
);
