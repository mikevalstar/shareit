import type { FC } from "hono/jsx";

export const Sparkline: FC<{ values: number[] }> = ({ values }) => {
  const max = Math.max(...values, 1);
  const label = `Daily views over the last ${values.length} days: ${values.join(", ")}`;
  return (
    <span role="img" aria-label={label} title={label} class="flex h-6 items-end gap-[3px]">
      {values.map((v) => (
        <span
          class={`w-1.5 rounded-sm ${v ? "bg-primary/65" : "bg-border-hover/75"}`}
          style={`height:max(3px, ${(v / max) * 100}%)`}
        />
      ))}
    </span>
  );
};
