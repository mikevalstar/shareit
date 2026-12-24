import { htmlThumbnail } from "./html-thumbnail";
import { mediaThumbnail } from "./media-thumbnail";
import { cachedThumbnail } from "./thumbnail-cache";

export function shareThumbnail(kind: string, id: string) {
  return cachedThumbnail(kind, id, () =>
    kind === "site" || kind === "plan" ? htmlThumbnail(kind, id) : mediaThumbnail(kind, id),
  );
}
