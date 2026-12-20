import { and, desc, gte, like, lt, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { db, schema } from "@/db";
import { eventDayTotals, eventKey, eventStatsForResources } from "@/lib/analytics";
import { previewImage } from "@/lib/link-thumbnail";
import { requireAuth } from "@/lib/auth";
import { buildPageMeta, likePattern, readPageQuery } from "@/lib/pagination";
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
  const pat = pq.q ? likePattern(pq.q) : null;

  const linkWhere = pat
    ? or(
        like(schema.shortlinks.slug, pat),
        like(schema.shortlinks.target, pat),
        like(schema.shortlinks.title, pat),
      )
    : undefined;
  const fileWhere = pat
    ? or(like(schema.files.slug, pat), like(schema.files.filename, pat))
    : undefined;
  const snippetWhere = pat
    ? or(
        like(schema.snippets.slug, pat),
        like(schema.snippets.title, pat),
        like(schema.snippets.description, pat),
      )
    : undefined;
  const pollWhere = pat
    ? or(like(schema.polls.slug, pat), like(schema.polls.title, pat))
    : undefined;
  const albumWhere = pat
    ? or(like(schema.albums.slug, pat), like(schema.albums.title, pat))
    : undefined;
  const planWhere = pat
    ? or(like(schema.plans.slug, pat), like(schema.plans.title, pat))
    : undefined;

  const links = db
    .select()
    .from(schema.shortlinks)
    .where(linkWhere)
    .orderBy(desc(schema.shortlinks.createdAt))
    .all();
  const files = db
    .select()
    .from(schema.files)
    .where(fileWhere)
    .orderBy(desc(schema.files.createdAt))
    .all();
  const sites = db
    .select()
    .from(schema.sites)
    .where(pat ? or(like(schema.sites.slug, pat), like(schema.sites.filename, pat)) : undefined)
    .all();
  const snippets = db
    .select()
    .from(schema.snippets)
    .where(snippetWhere)
    .orderBy(desc(schema.snippets.createdAt))
    .all();
  const plans = db
    .select()
    .from(schema.plans)
    .where(planWhere)
    .orderBy(desc(schema.plans.updatedAt))
    .all();
  const polls = db
    .select()
    .from(schema.polls)
    .where(pollWhere)
    .orderBy(desc(schema.polls.createdAt))
    .all();

  const albums = db
    .select()
    .from(schema.albums)
    .where(albumWhere)
    .orderBy(desc(schema.albums.createdAt))
    .all();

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
  const merged = [
    ...links.map((l) => ({
      _kind: "shortlink" as const,
      _id: l.id,
      slug: l.slug,
      label: l.title ?? l.pageTitle ?? l.target,
      link: l,
      createdAt: l.createdAt,
    })),
    ...sites.map((s) => ({
      _kind: "site" as const,
      _id: s.id,
      slug: s.slug,
      label: s.filename,
      createdAt: s.createdAt,
    })),
    ...files.map((f) => ({
      _kind: "file" as const,
      _id: f.id,
      slug: f.slug,
      label: f.filename,
      createdAt: f.createdAt,
    })),
    ...snippets.map((s) => ({
      _kind: "snippet" as const,
      _id: s.id,
      slug: s.slug,
      label: s.title ?? "Snippet",
      createdAt: s.createdAt,
    })),
    ...plans.map((p) => ({
      _kind: "plan" as const,
      _id: p.id,
      slug: p.slug,
      label: p.title,
      createdAt: p.updatedAt,
    })),
    ...polls.map((p) => ({
      _kind: "poll" as const,
      _id: p.id,
      slug: p.slug,
      label: p.title,
      createdAt: p.createdAt,
    })),
    ...albums.map((a) => ({
      _kind: "album" as const,
      _id: a.id,
      slug: a.slug,
      label: a.title,
      createdAt: a.createdAt,
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const total = merged.length;
  const page = merged.slice(pq.offset, pq.offset + pq.limit);

  const stats = eventStatsForResources(
    page.map((p) => ({ kind: p._kind, id: p._id })),
    now,
  );

  const items = page.map((it) => ({
    slug: it.slug,
    label: it.label,
    kind: it._kind,
    id: it._id,
    image: it._kind === "shortlink" ? previewImage(it.link) : undefined,
    createdAt: it.createdAt,
    views: stats.get(eventKey(it._kind, it._id))?.views ?? 0,
    spark: stats.get(eventKey(it._kind, it._id))?.spark ?? [],
  }));

  const days30 = eventDayTotals(now, 30);

  const meta = buildPageMeta("/admin", pq, total);
  return c.html(
    <Dashboard
      items={items}
      stats={{
        links: totalLinks,
        files: totalFiles,
        sites: pat
          ? (db
              .select({ n: sql<number>`count(*)` })
              .from(schema.sites)
              .get()?.n ?? 0)
          : sites.length,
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
