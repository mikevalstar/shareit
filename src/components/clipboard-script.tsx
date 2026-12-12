import type { FC } from "hono/jsx";
import { staticUrl } from "@/lib/static-url";

const SRC = await staticUrl("clipboard.js");

export const ClipboardScript: FC = () => (
  <>
    <div
      id="copy-status"
      role="status"
      class="pointer-events-none fixed bottom-[max(2rem,env(safe-area-inset-bottom))] left-1/2 z-[150] -translate-x-1/2 rounded-full bg-text px-5 py-2.5 text-sm font-semibold text-white shadow-lg empty:opacity-0 transition-opacity"
    />
    <script src={SRC} defer />
  </>
);
