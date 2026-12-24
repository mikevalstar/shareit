import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isExpired } from "./api-fields";
import { linkPreview } from "./link-preview";
import { suggestLink } from "./link-suggestions";
import { previewImage, queueThumbnail } from "./link-thumbnail";

type Link = typeof schema.shortlinks.$inferSelect;
type Field = "title" | "description";
type Draft = ReturnType<typeof suggestLink>;

// Keep the promise independent of the browser connection so a form submission
// can pick it up even if navigation has already closed the original request.
const drafts = new Map<string, { target: string; draft: Draft }>();
export function startDraft(input: Parameters<typeof suggestLink>[0], token: string) {
  const draft = suggestLink(input, AbortSignal.timeout(75000));
  if (drafts.size >= 64) drafts.delete(drafts.keys().next().value!);
  drafts.set(token, { target: input.target, draft });
  setTimeout(() => {
    if (drafts.get(token)?.draft === draft) drafts.delete(token);
  }, 90000).unref();
  return draft;
}

const jobs = new Map<string, Set<Field>>();
export function pendingLink(id: string) {
  return jobs.has(id);
}
export function protectEdits(id: string, edits: Partial<Pick<Link, Field>>) {
  const fields = jobs.get(id);
  if (edits.title !== undefined) fields?.delete("title");
  if (edits.description !== undefined) fields?.delete("description");
}

export function finishLink(row: Link, fields: Set<Field>, needsPreview: boolean, token?: string) {
  const active = token ? drafts.get(token) : undefined;
  const draft = active?.target === row.target ? active.draft : undefined;
  jobs.set(row.id, fields);
  const current = async () => {
    const saved = await db
      .select()
      .from(schema.shortlinks)
      .where(eq(schema.shortlinks.id, row.id))
      .get();
    if (saved?.target === row.target && !isExpired(saved.expiresAt)) return saved;
  };
  const run = async () => {
    const signal = AbortSignal.timeout(95000);
    if (needsPreview) {
      const preview = await linkPreview(row.target, signal).catch(() => null);
      const saved = await current();
      if (!saved) return;
      if (preview) {
        await db
          .update(schema.shortlinks)
          .set({
            pageTitle: saved.pageTitle || preview.title || null,
            image: saved.image || preview.image || null,
            description:
              fields.has("description") && !saved.description
                ? preview.description || null
                : saved.description,
          })
          .where(eq(schema.shortlinks.id, row.id))
          .run();
      }
    }
    const saved = await current();
    if (!saved) return;
    if (!(await previewImage(saved))) void queueThumbnail(saved);
    if (!fields.size) return;
    const result = await (draft ??
      suggestLink(
        {
          target: saved.target,
          title: saved.title ?? "",
          pageTitle: saved.pageTitle ?? "",
          description: saved.description ?? "",
        },
        signal,
      ));
    const latest = await current();
    if (!latest) return;
    const changes: Partial<Link> = {};
    for (const name of fields) {
      if (latest[name] === saved[name]) changes[name] = result[name];
    }
    if (Object.keys(changes).length)
      await db.update(schema.shortlinks).set(changes).where(eq(schema.shortlinks.id, row.id)).run();
  };
  void run()
    .catch(() => console.warn("Link metadata generation failed for", row.id))
    .finally(() => jobs.delete(row.id));
}
