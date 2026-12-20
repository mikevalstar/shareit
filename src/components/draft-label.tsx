import type { FC } from "hono/jsx";
import { Label } from "./label";

export const DraftLabel: FC<{ field: string; label: string }> = ({ field, label }) => (
  <div class="flex items-baseline justify-between">
    <Label for={field}>
      {label} <span class="font-normal text-text-muted">(optional)</span>
    </Label>
    <button
      type="button"
      id={`undo-${field}`}
      hidden
      class="cursor-pointer text-xs font-semibold text-primary hover:underline"
    >
      Undo {field}
    </button>
  </div>
);
