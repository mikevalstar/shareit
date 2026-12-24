import { siteEntry, storedBody } from "@/lib/storage";
import { sharePage } from "@/lib/search";
import { uploadTags } from "@/lib/tags";

import { join } from "node:path";
import { desc, eq, inArray } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { db, schema } from "@/db";
import { eventStatsForKind } from "@/lib/analytics";
import { apiExpiresAt, apiSlug, freeSlug, isExpired } from "@/lib/api-fields";
import { requireAuth } from "@/lib/auth";
import { fullUrl, siteUrl } from "@/lib/config";
import { newSlug } from "@/lib/ids";
import { buildPageMeta, readPageQuery } from "@/lib/pagination";
import { readJson } from "@/lib/read-json";
import {
  deploySite,
  InvalidSite,
  removeSite,
  republishSite,
  type Site,
  siteDir,
  validSitePath,
} from "@/lib/sites";
import { track } from "@/lib/track";
import { Files } from "@/views/pages";

const { sites } = schema;
const maxBytes = Number.parseInt(process.env.FILE_MAX_BYTES ?? "", 10) || 100 * 1024 * 1024;
const bySlug = async (slug: string) => db.select().from(sites).where(eq(sites.slug, slug)).get();
const uploadFields = z.object({ slug: apiSlug.optional(), expiresAt: apiExpiresAt.optional() });
function siteJson({ deploymentId: _, ...row }: Site) {
  return {
    ...row,
    expired: isExpired(row.expiresAt),
    url: fullUrl("site", row.slug),
    apiUrl: `${siteUrl}/api/sites/${row.slug}`,
  };
}

async function upload(c: Context, admin: boolean, current?: Site) {
  const error = (message: string, status: 400 | 409 | 413 = 400) =>
    admin ? c.text(message, status) : c.json({ error: message }, status);
  if (Number(c.req.header("content-length")) > maxBytes + 65536) return error("ZIP too large", 413);
  const form = await c.req.parseBody().catch(() => undefined);
  const file = form?.file;
  if (!form || !(file instanceof File) || !file.size)
    return error("Upload a ZIP in multipart field file");
  if (file.size > maxBytes) return error("ZIP too large", 413);
  try {
    if (current) {
      if ((form.slug && form.slug !== current.slug) || form.expiresAt || form.lifetime)
        return error("Republishing only replaces files. Use PATCH to change expiry.");
      const saved = await republishSite(file, current);
      if (!saved)
        return error("Site changed or expired during upload. Refresh before retrying.", 409);
      return admin ? c.redirect("/admin/sites") : c.json(siteJson(saved));
    }
    const days = admin && form.lifetime ? z.enum(["1", "7", "30"]).safeParse(form.lifetime) : null;
    if (days && !days.success) return error("Invalid auto-delete interval");
    const parsed = uploadFields.safeParse({
      slug: form.slug || undefined,
      expiresAt: days
        ? new Date(Date.now() + Number(days.data) * 86400000).toISOString()
        : form.expiresAt || undefined,
    });
    if (!parsed.success) return error("Invalid slug or expiresAt");
    const { slug, expiresAt } = parsed.data;
    const taken = async (value: string) => !!(await bySlug(value));
    if (slug && (await taken(slug))) return error("Slug is already taken", 409);
    const row = await deploySite(
      file,
      slug ?? (await freeSlug(taken)),
      expiresAt ? new Date(expiresAt) : null,
    );
    if (!row) return error("Slug is already taken", 409);
    if (!admin) await uploadTags(c, "sites", row.id);
    return admin ? c.redirect("/admin/sites") : c.json(siteJson(row), 201);
  } catch (e) {
    if (e instanceof InvalidSite) return error(e.message);
    throw e;
  }
}

export const sitesAdmin = new Hono();
sitesAdmin.use("*", requireAuth);
sitesAdmin.get("/sites", async (c) => {
  const pq = readPageQuery(c);
  const {
    total,
    rows: page,
    error,
  } = await sharePage(pq, "sites", (ids) =>
    db.select().from(schema.sites).where(inArray(schema.sites.id, ids)).all(),
  );
  const now = new Date();
  const stats = await eventStatsForKind(
    "site",
    page.map((s) => s.id),
    now,
  );
  const rows = page.map((s) => ({
    ...s,
    views: stats.get(s.id)?.views ?? 0,
    spark: stats.get(s.id)?.spark ?? [],
  }));
  return c.html(
    <Files
      kind="site"
      rows={rows}
      now={now}
      suggestedSlug={newSlug()}
      meta={buildPageMeta("/admin/sites", pq, total, error)}
    />,
  );
});
sitesAdmin.post("/sites", async (c) => upload(c, true));
sitesAdmin.post("/sites/:id/republish", async (c) => {
  const row = await db
    .select()
    .from(sites)
    .where(eq(sites.id, c.req.param("id")))
    .get();
  if (!row || isExpired(row.expiresAt)) return c.notFound();
  return upload(c, true, row);
});
sitesAdmin.post("/sites/:id/delete", async (c) => {
  const row = await db
    .select()
    .from(sites)
    .where(eq(sites.id, c.req.param("id")))
    .get();
  if (!row) return c.notFound();
  await removeSite(row.id);
  return c.redirect("/admin/sites");
});

export const siteApi = new Hono();
siteApi.post("/sites", async (c) => upload(c, false));
siteApi.put("/sites/:slug", async (c) => {
  const row = await bySlug(c.req.param("slug"));
  if (!row || isExpired(row.expiresAt)) return c.json({ error: "Site not found" }, 404);
  return upload(c, false, row);
});
siteApi.get("/sites", async (c) =>
  c.json((await db.select().from(sites).orderBy(desc(sites.createdAt)).all()).map(siteJson)),
);
siteApi.get("/sites/:slug", async (c) => {
  const row = await bySlug(c.req.param("slug"));
  return row ? c.json(siteJson(row)) : c.json({ error: "Site not found" }, 404);
});
siteApi.delete("/sites/:slug", async (c) => {
  const row = await bySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Site not found" }, 404);
  await removeSite(row.id);
  return c.json({ deleted: true });
});
siteApi.patch("/sites/:slug", async (c) => {
  const body = await readJson(c, z.strictObject({ expiresAt: apiExpiresAt }));
  if ("error" in body) return c.json({ error: body.error }, 400);
  const row = await bySlug(c.req.param("slug"));
  if (!row || isExpired(row.expiresAt)) return c.json({ error: "Site not found" }, 404);
  const expiresAt = body.data.expiresAt ? new Date(body.data.expiresAt) : null;
  if (isExpired(expiresAt)) {
    await removeSite(row.id);
    return c.json({ deleted: true });
  }
  return c.json(
    siteJson(
      await db.update(sites).set({ expiresAt }).where(eq(sites.id, row.id)).returning().get(),
    ),
  );
});

export const sitePublic = new Hono();
sitePublic.get("/sites/:slug/*", async (c) => {
  const row = await bySlug(c.req.param("slug"));
  if (!row || isExpired(row.expiresAt)) return c.notFound();
  const url = new URL(c.req.url);
  const parts = url.pathname.split("/");
  if (parts.length === 3) return c.redirect(`${url.pathname}/${url.search}`, 301);
  let path: string;
  try {
    path = decodeURIComponent(parts.slice(3).join("/"));
  } catch {
    return c.notFound();
  }
  if (!path || path.endsWith("/")) path += "index.html";
  if (!validSitePath(path)) return c.notFound();
  const dest = join(siteDir(row.deploymentId ?? row.id), path);
  const info = await siteEntry(dest);
  if (!info) return c.notFound();
  if (info === "directory" && !url.pathname.endsWith("/"))
    return c.redirect(`${url.pathname}/${url.search}`, 301);
  if (info !== "file") return c.notFound();
  const file = Bun.file(dest);
  if (file.type.startsWith("text/html")) await track(c, "site", row.id, "view");
  return new Response(storedBody(dest), {
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // Scripts run in an opaque origin. Allow module, font and fetch requests to public assets.
      "Content-Security-Policy": "sandbox allow-scripts",
      "Access-Control-Allow-Origin": "*",
    },
  });
});
