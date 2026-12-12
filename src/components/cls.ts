/* Class-name constants shared across the primitive components.
   Single source of truth so JSX stays terse and components share the
   same look without re-deriving utility strings. */

export const cls = {
  btn: "inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-xl text-sm font-semibold leading-tight cursor-pointer text-center",
  btnPrimary:
    "bg-(--color-primary) text-white shadow-[0_2px_3px_#142d6b18,inset_0_-1px_0_#142d6b26] hover:bg-(--color-primary-hover)",
  btnGhost:
    "bg-(--color-bg-card) border border-(--color-border) text-(--color-text) hover:border-(--color-primary) hover:text-(--color-primary)",
  btnDanger:
    "bg-transparent border border-(--color-border) text-(--color-text-muted) hover:border-(--color-danger) hover:text-(--color-danger)",
  btnSm: "min-h-9! px-3! py-1.5! text-[13px] rounded-lg!",

  iconBtn:
    "inline-flex size-10 shrink-0 sm:size-9 items-center justify-center rounded-lg border border-transparent bg-transparent text-(--color-text-muted) cursor-pointer hover:border-(--color-border) hover:bg-primary-light hover:text-(--color-primary)",

  card: "bg-(--color-bg-card) border border-(--color-border) rounded-2xl min-w-0 shadow-paper",
  input:
    "min-w-0 max-w-full w-full min-h-11 px-3.5 py-2.5 bg-(--color-bg-card) border border-[#cbd1dc] rounded-xl text-(--color-text) text-sm placeholder:text-(--color-text-soft) hover:not-focus:border-(--color-border-hover) focus:outline-none focus:border-(--color-primary) focus:ring-[3px] focus:ring-(--color-primary-light)",

  textarea:
    "min-w-0 max-w-full w-full min-h-11 px-3.5 py-2.5 bg-(--color-bg-card) border border-[#cbd1dc] rounded-xl text-(--color-text) font-mono text-[14px] leading-relaxed placeholder:text-(--color-text-soft) hover:not-focus:border-(--color-border-hover) focus:outline-none focus:border-(--color-primary) focus:ring-[3px] focus:ring-(--color-primary-light)",

  label: "block text-sm font-semibold text-(--color-text) mb-1.5",
  help: "block mt-1.5 text-[13px] text-(--color-text-soft)",

  /* Rendered Markdown/HTML (poll descriptions and options) — no typography plugin. */
  prose:
    "overflow-x-auto [overflow-wrap:anywhere] [&_a]:text-(--color-primary) [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-(--color-primary-hover) [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_code]:rounded [&_code]:bg-(--color-code-inline-bg) [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-(--color-code-inline-text) [&_strong]:font-semibold",
};
