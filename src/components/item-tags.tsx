import type { FC } from "hono/jsx";
import { TagIcon } from "./tag-icon";
import type { TagLabel } from "@/lib/tags";
import { Tag } from "lucide-static";
import { staticUrl } from "@/lib/static-url";
import { IconButton } from "./icon-button";
import { Icon, XIcon } from "./icons";

const script = await staticUrl("item-tags.js");

export const TagLabels: FC<{ labels: TagLabel[] }> = ({ labels }) => (
  <ul
    data-tag-labels
    aria-label="Applied tags"
    class="mt-1.5 flex flex-wrap gap-1 empty:hidden in-[.share-grid]:hidden"
  >
    {labels.map(({ tag, icon }) => (
      <li class="inline-flex items-center gap-1 max-w-full wrap-anywhere rounded-full bg-primary-light/60 px-2 py-0.5 text-xs font-medium text-primary">
        <TagIcon name={icon} size={12} />
        {tag}
      </li>
    ))}
  </ul>
);

export const ItemTagsButton: FC<{ kind: string; id: string }> = ({ kind, id }) => (
  <IconButton
    type="button"
    title="Edit tags"
    aria-label="Edit tags"
    aria-haspopup="dialog"
    data-item-tags={`/admin/item-tags/${kind}/${id}`}
  >
    <Icon svg={Tag} size={16} />
  </IconButton>
);

export const ItemTagsDialog: FC = () => (
  <>
    <dialog
      id="item-tags"
      aria-labelledby="item-tags-title"
      class="m-auto w-[min(28rem,92vw)] rounded-2xl border border-border bg-white p-5 text-text shadow-paper backdrop:bg-black/40"
    >
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-semibold" id="item-tags-title">
          Private tags
        </h2>
        <form method="dialog">
          <IconButton type="submit" aria-label="Close">
            <XIcon />
          </IconButton>
        </form>
      </div>
      <div data-editor />
      <p role="status" class="mt-2 text-sm text-text-muted" />
    </dialog>
    <script src={script} defer />
  </>
);
