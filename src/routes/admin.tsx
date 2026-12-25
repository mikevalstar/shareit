import { fullUrl } from "@/lib/config";
import { videoTypes } from "@/lib/videos";
import { directDownload } from "@/lib/download";
import { storedFile } from "@/lib/storage";
import { searchShares, shareKinds } from "@/lib/search";
import { and, count, gte, inArray, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { db, schema } from "@/db";
import { eventDayTotals, eventKey, eventStatsForResources } from "@/lib/analytics";
import { previewImage } from "@/lib/link-thumbnail";
import { requireAuth } from "@/lib/auth";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import { shareThumbnail } from "@/lib/share-thumbnail";
import { revokeAllStreams } from "@/lib/plan-stream";
import { getOrCreateShareKey, regenerateShareKey } from "@/lib/share-key";
import { ollamaStatus } from "@/lib/ollama";
import { OllamaDetails } from "@/views/pages/settings";
import { Dashboard, Settings } from "@/views/pages";

export const admin = new Hono();
admin.use("*", requireAuth);

admin.get("/palette", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { q } = readPageQuery(c);
  const { items, error, total } = await searchShares({ q, page: 1, offset: 0, limit: q ? 10 : 5 });
  return c.json({
    error,
    total,
    shares: items.map(({ kind, video, label, slug }) => {
      const type = video ? "video" : shareKinds[kind];
      return {
        label: label || slug,
        type: type === "shortlink" ? "link" : type,
        url: fullUrl(type, slug),
      };
    }),
  });
});

admin.get("/settings", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const queue = (
    await db.all<{ pending: number; failed: number }>(
      sql`select count(*) filter(where status='pending') pending,count(*) filter(where status='failed') failed from tag_jobs`,
    )
  )[0]!;
  return c.html(<Settings shareKey={await getOrCreateShareKey()} queue={queue} />);
});

admin.get("/settings/ollama", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.html(<OllamaDetails status={await ollamaStatus()} />);
});

admin.post("/settings/key/regenerate", async (c) => {
  await regenerateShareKey();
  revokeAllStreams();
  return c.redirect("/admin/settings");
});

admin.get("/thumbnails/:kind/:id", async (c) => {
  const { kind, id } = c.req.param();
  c.header("Cache-Control", "private, no-store");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const path = await shareThumbnail(kind, id);
    if (!path) return c.notFound();
    return (
      directDownload(c.req.method, path, null, "image/webp") ??
      c.body(storedFile(path).stream(), 200, {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
      })
    );
  } catch {
    return c.notFound();
  }
});

admin.get("/", async (c) => {
  const pq = readPageQuery(c);
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const [{ items: page, total, error }, totals, days30] = await Promise.all([
    searchShares(pq),
    db
      .select({
        links: db.$count(schema.shortlinks),
        files: db.$count(schema.files),
        videos: db.$count(schema.files, inArray(schema.files.mime, videoTypes)),
        sites: db.$count(schema.sites),
        snippets: db.$count(schema.snippets),
        plans: db.$count(schema.plans),
        polls: db.$count(schema.polls),
        albums: db.$count(schema.albums),
        events: count(),
        thisWeek: db.$count(schema.events, gte(schema.events.createdAt, sevenDaysAgo)),
        lastWeek: db.$count(
          schema.events,
          and(
            gte(schema.events.createdAt, fourteenDaysAgo),
            lt(schema.events.createdAt, sevenDaysAgo),
          ),
        ),
      })
      .from(schema.events)
      .get(),
    eventDayTotals(now, 30),
  ]);
  const { thisWeek, lastWeek, ...counts } = totals!;
  counts.files -= counts.videos;
  const linkIds = page.filter((it) => it.kind === "links").map((it) => it.resource);
  const images = new Map(
    linkIds.length
      ? await Promise.all(
          (
            await db
              .select()
              .from(schema.shortlinks)
              .where(inArray(schema.shortlinks.id, linkIds))
              .all()
          ).map(async (link) => [link.id, await previewImage(link)] as const),
        )
      : [],
  );
  const rows = page.map((it) => ({
    kind: shareKinds[it.kind],
    video: !!it.video,
    id: it.resource,
    label: it.label,
    slug: it.slug,
    createdAt: new Date(it.dated * 1000),
    image: it.kind === "links" ? images.get(it.resource) : undefined,
  }));
  const stats = await eventStatsForResources(rows, now);
  const items = rows.map((it) => {
    const activity = stats.get(eventKey(it.kind, it.id));
    return { ...it, views: activity?.views ?? 0, spark: activity?.spark ?? [] };
  });

  const meta = buildPageMeta("/admin", pq, total, error);
  return c.html(
    <Dashboard
      items={items}
      stats={counts}
      trend={{ thisWeek, lastWeek }}
      days30={days30}
      meta={meta}
    />,
  );
});
