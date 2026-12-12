import type { FC, PropsWithChildren } from "hono/jsx";
import { cls } from "./cls";

export const Card: FC<PropsWithChildren<{ class?: string }>> = ({ class: extra, children }) => (
  <div class={`${cls.card}${extra ? ` ${extra}` : ""}`}>{children}</div>
);
