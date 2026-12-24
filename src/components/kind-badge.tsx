import type { FC } from "hono/jsx";
import {
  Code as LCode,
  File as LFile,
  FileText as LFileText,
  Globe as LGlobe,
  Images as LImages,
  Inbox as LInbox,
  Link as LLink,
  Video,
  Vote as LVote,
} from "lucide-static";
import { Icon } from "./icons";

const KIND_BG: Record<string, string> = {
  site: "bg-[#def5f6] text-(--color-accent-teal)",
  video: "bg-[#f1eaff] text-(--color-secondary)",
  file: "bg-[#fff1da] text-(--color-accent-amber)",
  snippet: "bg-[#f1eaff] text-(--color-secondary)",
  shortlink: "bg-[#e8efff] text-(--color-primary)",
  inbox: "bg-[#edf1f6] text-(--color-text)",
  plan: "bg-[#def5f6] text-(--color-accent-teal)",
  poll: "bg-[#ffeaf1] text-(--color-accent-rose)",
  album: "bg-[#e0f6e9] text-(--color-success)",
};

export const KindBadge: FC<{ kind: string; size?: number }> = ({ kind, size = 19 }) => {
  const svg =
    kind === "video"
      ? Video
      : kind === "site"
        ? LGlobe
        : kind === "file"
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
      class={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${KIND_BG[kind] ?? KIND_BG.shortlink}`}
      role="img"
      aria-label={kind === "shortlink" ? "Link" : kind}
    >
      <Icon svg={svg} size={size} />
    </span>
  );
};
