import type { FC } from "hono/jsx";
import {
  Code as LCode,
  File as LFile,
  FileText as LFileText,
  Images as LImages,
  Inbox as LInbox,
  Link as LLink,
  Vote as LVote,
} from "lucide-static";
import { Icon } from "./icons";

const KIND_BG: Record<string, string> = {
  file: "bg-(--color-accent-amber)",
  snippet: "bg-(--color-secondary)",
  shortlink: "bg-(--color-primary)",
  inbox: "bg-(--color-text)",
  plan: "bg-(--color-accent-teal)",
  poll: "bg-(--color-accent-rose)",
  album: "bg-(--color-success)",
};

export const KindBadge: FC<{ kind: string; size?: number }> = ({ kind, size = 14 }) => {
  const svg =
    kind === "file"
      ? LFile
      : kind === "snippet"
        ? LCode
        : kind === "inbox"
          ? LInbox
          : kind === "plan"
            ? LFileText
            : kind === "poll"
              ? LVote
              : kind === "album"
                ? LImages
                : LLink;
  return (
    <span
      class={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${KIND_BG[kind] ?? KIND_BG.shortlink}`}
      aria-hidden="true"
    >
      <Icon svg={svg} size={size} />
    </span>
  );
};
