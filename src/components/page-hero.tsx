import type { FC, PropsWithChildren } from "hono/jsx";

export const PageHero: FC<
  PropsWithChildren<{
    eyebrow?: string;
    title: string;
    lede?: any;
    cta?: any;
  }>
> = ({ eyebrow, title, lede, cta, children }) => (
  <header class="mb-7 flex flex-wrap items-center justify-between gap-x-8 gap-y-5 sm:mb-9">
    <div class="min-w-0 flex-auto basis-[20rem]">
      {eyebrow && <p class="mb-2 text-sm font-semibold text-primary">{eyebrow}</p>}
      <h1 class="font-display text-[clamp(2.35rem,4.5vw,3.5rem)] font-[470] leading-[1.09] tracking-[-.035em]">
        {title}
      </h1>
      {lede && <p class="mt-2 max-w-[66ch] leading-relaxed text-text-muted">{lede}</p>}
      {children}
    </div>
    {cta && <div class="flex flex-wrap items-center gap-2">{cta}</div>}
  </header>
);
