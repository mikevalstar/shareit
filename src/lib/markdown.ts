import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";

const md = new Marked({
  async: false,
  // Sanitizing removes form controls, so task lists use symbols.
  renderer: { checkbox: ({ checked }) => (checked ? "☑ " : "☐ ") },
});

/* Agents holding only the share key write this content, and it renders on the admin's origin.
   Keep formatting HTML; drop scripts, handlers, styles and classes (which could overlay the page).
   Links open in a new tab so voters don't lose their half-filled ballot. */
const sanitize = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "del", "ins", "details", "summary"],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      th: ["align", "colspan", "rowspan"],
      td: ["align", "colspan", "rowspan"],
      ol: ["start"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
    },
  });

export const renderMarkdown = (src: string) => sanitize(md.parse(src) as string);
export const renderInline = (src: string) => sanitize(md.parseInline(src) as string);

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

/* For places that can't render HTML: og:description, the preview image, CSV headers. */
export function plainText(src: string): string {
  return renderInline(src)
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, " ")
    .trim();
}
