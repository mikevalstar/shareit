import { searchShares, shareKinds } from "@/lib/search";
import { and, gte, inArray, lt, sql } from "drizzle-orm";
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

admin.get("/settings", (c) => {
  c.header("Cache-Control", "private, no-store");
  const queue = db.all<{ pending: number; failed: number }>(
    sql`select count(*) filter(where status='pending') pending,count(*) filter(where status='failed') failed from tag_jobs`,
  )[0]!;
  return c.html(<Settings shareKey={getOrCreateShareKey()} queue={queue} />);
});

admin.get("/settings/ollama", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.html(<OllamaDetails status={await ollamaStatus()} />);
});

admin.post("/settings/key/regenerate", (c) => {
  regenerateShareKey();
  revokeAllStreams();
  return c.redirect("/admin/settings");
});

admin.get("/thumbnails/:kind/:id", async (c) => {
  const { kind, id } = c.req.param();
  c.header("Cache-Control", "private, no-store");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const image = await shareThumbnail(kind, id, c.req.raw.signal);
    if (!image) return c.notFound();
    return c.body(new Uint8Array(image), 200, {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
    });
  } catch {
    return c.notFound();
  }
});

admin.get("/", (c) => {
  const pq = readPageQuery(c);
  const { items: page, total, error } = searchShares(pq);
  const linkIds = page.filter((it) => it.kind === "links").map((it) => it.resource);
  const images = new Map(
    linkIds.length
      ? db
          .select()
          .from(schema.shortlinks)
          .where(inArray(schema.shortlinks.id, linkIds))
          .all()
          .map((link) => [link.id, previewImage(link)])
      : [],
  );
  const totalSites =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.sites)
      .get()?.n ?? 0;
  const totalEvents =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.events)
      .get()?.n ?? 0;
  const totalLinks =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.shortlinks)
      .get()?.n ?? 0;
  const totalFiles =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.files)
      .get()?.n ?? 0;
  const totalSnippets =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.snippets)
      .get()?.n ?? 0;
  const totalPlans =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.plans)
      .get()?.n ?? 0;
  const totalPolls =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.polls)
      .get()?.n ?? 0;
  const totalAlbums =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.albums)
      .get()?.n ?? 0;

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const thisWeek =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.events)
      .where(gte(schema.events.createdAt, sevenDaysAgo))
      .get()?.n ?? 0;
  const lastWeek =
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.events)
      .where(
        and(
          gte(schema.events.createdAt, fourteenDaysAgo),
          lt(schema.events.createdAt, sevenDaysAgo),
        ),
      )
      .get()?.n ?? 0;
  const rows = page.map((it) => ({
    kind: shareKinds[it.kind],
    id: it.resource,
    label: it.label,
    slug: it.slug,
    createdAt: new Date(it.dated * 1000),
    image: it.kind === "links" ? images.get(it.resource) : undefined,
  }));
  const stats = eventStatsForResources(rows, now);
  const items = rows.map((it) => {
    const activity = stats.get(eventKey(it.kind, it.id));
    return { ...it, views: activity?.views ?? 0, spark: activity?.spark ?? [] };
  });

  const days30 = eventDayTotals(now, 30);

  const meta = buildPageMeta("/admin", pq, total, error);
  return c.html(
    <Dashboard
      items={items}
      stats={{
        links: totalLinks,
        files: totalFiles,
        sites: totalSites,
        snippets: totalSnippets,
        plans: totalPlans,
        polls: totalPolls,
        albums: totalAlbums,
        events: totalEvents,
      }}
      trend={{ thisWeek, lastWeek }}
      days30={days30}
      meta={meta}
    />,
  );
});
