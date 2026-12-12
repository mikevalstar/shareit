import type { Child, FC, PropsWithChildren } from "hono/jsx";
import { staticUrl } from "@/lib/static-url";
import { Brand } from "./brand-mark";
import { LinkIcon } from "./icons";

const art = {
  coast: await staticUrl("coast.webp"),
  lake: await staticUrl("lake.webp"),
  night: await staticUrl("night.webp"),
};

// Reserve space below the title for each illustration's horizon. Long titles extend
// the sky above the artwork. On desktop the lake frames the entire ballot instead.
const framing = {
  coast: "bg-[#fcecd7] pb-[clamp(4.25rem,6.5vw,11rem)] pt-4 sm:pt-5",
  night: "bg-[#08204d] text-white pb-[clamp(5.25rem,7.5vw,11rem)] pt-4 sm:pt-5",
  lake: "pb-[max(6.5rem,17vw)] pt-6 lg:pb-7 lg:pt-7",
};

// Keep the panoramas at their natural 3:1 ratio. Crop the sky on wide screens
// and fade the northern lights behind longer titles.
const panorama = "h-full max-h-[33.333vw] object-cover mask-t-from-70% mask-t-to-95%";
const landscape = {
  coast: `${panorama} object-[center_69%] min-[110rem]:object-[center_75%] min-[110rem]:mask-t-from-90%`,
  night: `${panorama} object-[center_70%] sm:[mask-image:linear-gradient(transparent_3rem,black_8rem),radial-gradient(ellipse_48%_90%_at_50%_25%,transparent_32%,black_92%)] sm:[mask-composite:intersect]`,
  lake: "mask-t-from-70% lg:fixed lg:max-h-[72svh]",
};

export const CopyLink: FC<{ url: string; dark?: boolean; compact?: boolean }> = ({
  url,
  dark,
  compact,
}) => (
  <button
    type="button"
    class={`copy-btn inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border text-sm font-semibold ${compact ? "size-11" : "min-h-11 px-4 sm:px-5"} ${dark ? "border-white/30 text-white hover:bg-white/10 focus-visible:outline-white" : "border-text/25 hover:border-primary hover:text-primary"}`}
    data-clipboard-text={url}
    title="Copy link"
    aria-label="Copy link"
  >
    <LinkIcon size={17} />
    {!compact && "Copy link"}
  </button>
);

export const ShareMasthead: FC<
  PropsWithChildren<{
    scene: keyof typeof art;
    title: string;
    url: string;
    kicker: string;
    authed: boolean;
    actions?: Child;
  }>
> = ({ scene, title, url, kicker, authed, actions, children }) => {
  const dark = scene === "night";
  const last = title.trimEnd().lastIndexOf(" ");
  const size =
    title.length > 70
      ? "text-[clamp(2rem,4vw,3.5rem)]"
      : title.length > 34
        ? "text-[clamp(2.2rem,4.8vw,4.2rem)]"
        : "text-[clamp(2.6rem,5.3vw,5rem)]";

  return (
    <header class={`relative isolate ${framing[scene]}`}>
      <img
        alt=""
        src={art[scene]}
        fetchpriority="high"
        class={`pointer-events-none absolute bottom-0 -z-10 w-full ${landscape[scene]}`}
      />
      {scene === "lake" && (
        // Fade the fixed mountains behind the question on short screens and long ballots.
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-x-0 top-0 -bottom-14 -z-10 hidden bg-[linear-gradient(#fffaf2,#fff5e7_calc(100%_-_6rem),transparent)] lg:block"
        />
      )}
      <div
        class={`mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-5 sm:px-10 lg:px-16 ${authed ? "justify-end" : "justify-between"} ${dark ? "[&_a]:text-white [&_a:hover]:text-teal-200 [&_a]:focus-visible:outline-white" : ""}`}
      >
        {!authed && <Brand />}
        {actions}
        <CopyLink url={url} dark={dark} />
      </div>
      <div
        class={`mx-auto px-5 text-center ${scene === "lake" ? "mt-8 max-w-[58rem] sm:mt-10 lg:mt-7" : "mt-4 sm:mt-3 sm:max-w-[min(66%,58rem)]"}`}
      >
        <div
          class={`mb-3 flex items-center justify-center gap-3 text-xs font-bold uppercase tracking-[.19em] before:h-px before:w-7 before:bg-current before:opacity-40 after:h-px after:w-7 after:bg-current after:opacity-40 ${dark ? "text-teal-200" : "text-primary"}`}
        >
          {kicker}
        </div>
        <h1 class={`font-display font-[465] leading-[1.04] tracking-[-.03em] ${size}`}>
          {last > 0 && scene !== "night" ? (
            <>
              {title.slice(0, last + 1)}
              <em class="font-[430] text-primary">{title.slice(last + 1)}</em>
            </>
          ) : (
            title
          )}
        </h1>
        {children}
      </div>
    </header>
  );
};
