import { clearThumbnail, warmThumbnail } from "@/lib/thumbnail-cache";
import { putFile, removeFile, storedFile } from "@/lib/storage";

import { extname, join } from "node:path";
import { desc, eq, isNull, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Hono } from "hono";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { notifyInbox, setInboxPush } from "@/lib/inbox-push";
import { newId } from "@/lib/ids";
import { rateLimit } from "@/lib/rate-limit";
import { buildPageMeta, likePattern, readPageQuery } from "@/lib/pagination";
import { Inbox, type InboxRow, InboxSend } from "@/views/pages";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
const INBOX_DIR = process.env.INBOX_DIR ?? join(UPLOAD_DIR, "inbox");
const MAX_BYTES = Number.parseInt(process.env.INBOX_MAX_BYTES ?? "", 10) || 50 * 1024 * 1024;

// Shared by every sender: addresses are cheap to change, and disk is what needs protecting.
const uploads = rateLimit(30, 60 * 60_000);

function clientIp(c: { req: { header: (k: string) => string | undefined } }): string {
  return (
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? c.req.header("x-real-ip") ?? "unknown"
  );
}

export const inboxPublic = new Hono();

inboxPublic.get("/inbox", (c) => {
  const ok = c.req.query("ok") === "1";
  const err = c.req.query("err");
  const error =
    err === "too-large"
      ? `That file is larger than ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`
      : err === "rate"
        ? "The inbox is taking a break after a lot of uploads. Please try again in an hour."
        : err === "empty"
          ? "Please choose a file before sending."
          : null;
  return c.html(<InboxSend ok={ok} error={error} maxBytes={MAX_BYTES} />);
});

inboxPublic.post("/inbox", async (c) => {
  const len = Number.parseInt(c.req.header("content-length") ?? "0", 10);
  if (len && len > MAX_BYTES + 64 * 1024) return c.redirect("/inbox?err=too-large");

  let form: Record<string, unknown>;
  try {
    form = (await c.req.parseBody()) as Record<string, unknown>;
  } catch {
    return c.redirect("/inbox?err=too-large");
  }

  const file = form.file;
  if (!(file instanceof File) || file.size === 0) return c.redirect("/inbox?err=empty");
  if (file.size > MAX_BYTES) return c.redirect("/inbox?err=too-large");
  if (!uploads.take("inbox")) return c.redirect("/inbox?err=rate");

  const noteRaw = typeof form.note === "string" ? form.note.trim() : "";
  const note = noteRaw ? noteRaw.slice(0, 500) : null;

  const id = newId();
  const ext = extname(file.name);
  const storagePath = join(INBOX_DIR, `${id}${ext}`);
  await putFile(storagePath, file);

  await db
    .insert(schema.inbox)
    .values({
      id,
      filename: file.name,
      mime: file.type || "application/octet-stream",
      size: file.size,
      storagePath,
      note,
      ip: clientIp(c),
      userAgent: c.req.header("user-agent") ?? null,
    })
    .run();

  warmThumbnail("inbox", id);
  void notifyInbox().catch(() => console.warn("Unable to send inbox notifications"));
  return c.redirect("/inbox?ok=1");
});

export const inboxAdmin = new Hono();
inboxAdmin.use("*", requireAuth);

inboxAdmin.post("/inbox/push", async (c) => {
  if (c.req.header("content-type") !== "application/json") return c.body(null, 415);
  const result = z
    .object({ endpoint: z.string().max(4096), enabled: z.boolean() })
    .safeParse(await c.req.json().catch(() => null));
  if (!result.success) return c.body(null, 400);
  const { endpoint, enabled } = result.data;
  const url = URL.parse(endpoint);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !(
      url.hostname.endsWith(".push.apple.com") ||
      url.hostname === "fcm.googleapis.com" ||
      url.hostname === "updates.push.services.mozilla.com" ||
      url.hostname.endsWith(".notify.windows.com")
    )
  )
    return c.body(null, 400);
  await setInboxPush(endpoint, enabled);
  return c.body(null, 204);
});

inboxAdmin.get("/inbox", async (c) => {
  const pq = readPageQuery(c);
  const where = pq.q
    ? or(
        like(schema.inbox.filename, likePattern(pq.q)),
        like(schema.inbox.mime, likePattern(pq.q)),
        like(schema.inbox.note, likePattern(pq.q)),
      )
    : undefined;

  const total =
    (
      await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.inbox)
        .where(where)
        .get()
    )?.n ?? 0;

  const all = await db
    .select()
    .from(schema.inbox)
    .where(where)
    .orderBy(desc(schema.inbox.createdAt))
    .limit(pq.limit)
    .offset(pq.offset)
    .all();

  const unread =
    (
      await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.inbox)
        .where(isNull(schema.inbox.readAt))
        .get()
    )?.n ?? 0;

  const now = new Date();
  const rows: InboxRow[] = all.map((r) => ({
    id: r.id,
    filename: r.filename,
    mime: r.mime,
    size: r.size,
    note: r.note,
    ip: r.ip,
    readAt: r.readAt,
    createdAt: r.createdAt,
  }));

  const meta = buildPageMeta("/admin/inbox", pq, total);
  return c.html(<Inbox rows={rows} now={now} meta={meta} unread={unread} />);
});

inboxAdmin.get("/inbox/:id/download", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.inbox).where(eq(schema.inbox.id, id)).get();
  if (!row) return c.notFound();
  if (!row.readAt) {
    await db.update(schema.inbox).set({ readAt: new Date() }).where(eq(schema.inbox.id, id)).run();
  }
  const f = storedFile(row.storagePath);
  if (!(await f.exists())) return c.notFound();
  c.header("Content-Type", row.mime);
  c.header("Content-Disposition", `attachment; filename="${encodeURIComponent(row.filename)}"`);
  return c.body(f.stream());
});

inboxAdmin.post("/inbox/:id/delete", async (c) => {
  const id = c.req.param("id");
  const row = await db.select().from(schema.inbox).where(eq(schema.inbox.id, id)).get();
  if (!row) return c.notFound();
  await removeFile(row.storagePath);
  await db.delete(schema.inbox).where(eq(schema.inbox.id, id)).run();
  await clearThumbnail("inbox", id);
  return c.redirect("/admin/inbox");
});
