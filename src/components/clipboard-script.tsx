import type { FC } from "hono/jsx";
import { staticUrl } from "@/lib/static-url";

const SRC = await staticUrl("clipboard.js");

export const ClipboardScript: FC = () => <script src={SRC} defer />;
