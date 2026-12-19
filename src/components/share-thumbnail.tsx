import type { FC } from "hono/jsx";
import { KindBadge } from "./kind-badge";
import type { EventKind } from "@/lib/analytics";

type Props = {
  id: string;
  kind: Exclude<EventKind, "photo"> | "inbox";
  href: string;
  image?: string | null;
};

export const ShareThumbnail: FC<Props> = ({ kind, id, href, image }) => {
  const link = kind === "shortlink";
  const src = link ? image : `/admin/thumbnails/${kind}/${id}`;
  return (
    <a
      href={href}
      aria-label={`Open ${link ? "link" : kind} preview`}
      tabindex={-1}
      class="relative grid aspect-video w-24 place-items-center overflow-hidden rounded-lg bg-bg-sunken ring-1 ring-inset ring-black/5 sm:w-36"
    >
      <img
        id={link ? `thumb-${id}` : undefined}
        src={src || undefined}
        hidden={!src}
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        alt=""
        class="peer absolute inset-0 size-full object-cover"
        onerror="this.hidden=true"
      />
      <span class="hidden peer-[[hidden]]:block">
        <KindBadge kind={kind} />
      </span>
    </a>
  );
};
