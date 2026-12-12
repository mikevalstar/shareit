import type { FC } from "hono/jsx";

export const Brand: FC<{ href?: string }> = ({ href = "/" }) => (
  <a
    href={href}
    class="inline-flex shrink-0 items-center gap-2 rounded-md text-[1.55rem] font-[780] leading-none tracking-[-.065em] hover:text-primary"
  >
    <img src="/static/plane.svg" alt="" class="w-9" width="36" height="33" />
    ShareIt
  </a>
);

/* A larger version of the mark, with its flight path, on the illustrated pages. */
export const Flight: FC<{ class: string }> = ({ class: classes }) => (
  <svg aria-hidden="true" viewBox="0 0 260 120" class={`pointer-events-none absolute ${classes}`}>
    <path
      d="M2 112C83 110 144 45 101 45C64 45 86 135 203 43"
      fill="none"
      stroke="#264b96"
      strokeWidth="1.8"
      strokeDasharray="5 7"
      strokeLinecap="round"
    />
    <image href="/static/plane.svg" x="196" y="0" width="62" height="57" />
  </svg>
);
