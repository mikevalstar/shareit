import { Hono } from "hono";
import { fullUrl } from "@/lib/config";
import { readPageQuery } from "@/lib/pagination";
import { searchShares, shareKinds } from "@/lib/search";

export const searchApi = new Hono();
searchApi.get("/search", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { page, type, tag, after, before } = c.req.query();
  if (page !== undefined && (!/^[1-9]\d*$/.test(page) || Number(page) > 2147483647))
    return c.json({ error: "Expected a positive page number." }, 400);
  const pq = readPageQuery(c);
  const { items, total, error } = await searchShares(pq, { type, tag, after, before });
  if (error) return c.json({ error }, 400);
  const now = Date.now();
  return c.json({
    page: pq.page,
    pageSize: pq.limit,
    total,
    results: items.map(({ kind, slug, label, tags, dated, expires_at, video }) => ({
      type: kind.slice(0, -1),
      slug,
      title: label,
      url: fullUrl(shareKinds[kind], slug),
      playerUrl: video ? fullUrl("video", slug) : undefined,
      tags: tags ? tags.split("\n") : [],
      date: new Date(dated * 1000),
      expired: expires_at !== null && expires_at * 1000 <= now,
    })),
  });
});
