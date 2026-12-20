import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth";

import { assign, assigned, catalog, resources, tagList, tagName, type Resource } from "@/lib/tags";
import { Button } from "@/components/button";
import { TagLabels } from "@/components/item-tags";
import { Input } from "@/components/input";
import { PageHero } from "@/components/page-hero";
import { CreateBar } from "@/components/share-list";
import { Layout } from "@/views/layout";

export const tagsApi = new Hono();
tagsApi.use("/tags/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
tagsApi.get("/tags", (c) => c.json(catalog()));
tagsApi.post("/tags", async (c) => {
  const name = tagName.safeParse(
    (await c.req.json<Record<string, unknown>>().catch(() => null))?.name,
  );
  if (!name.success) return c.json({ error: "Invalid tag name" }, 400);
  db.run(sql`insert or ignore into tags(name) values(${name.data})`);
  return c.json({ name: name.data });
});
tagsApi.on(["GET", "POST"], "/tags/:kind/:slug", async (c) => {
  const { kind, slug } = c.req.param();
  if (kind === "inbox") return c.notFound();
  const names =
    c.req.method === "POST"
      ? tagList.safeParse((await c.req.json<Record<string, unknown>>().catch(() => null))?.tags)
      : null;
  if (names && !names.success) return c.json({ error: "Invalid tags" }, 400);
  const row = db.all<Resource>(
    sql`select * from ${resources} where kind=${kind} and slug=${slug}`,
  )[0];
  if (!row) return c.json({ error: "Share not found" }, 404);
  if (names) assign(kind, row.id, names.data, "agent");
  return c.json({ tags: assigned(kind, row.id) });
});

export const tagsAdmin = new Hono();
tagsAdmin.use("*", requireAuth);
tagsAdmin.get("/tags", (c) => {
  c.header("Cache-Control", "private, no-store");
  const all = catalog();
  const query = c.req.query("q")?.trim().toLowerCase() ?? "";
  const visible = all.filter((t) => t.name.includes(query));
  const selected = all.find((t) => t.name === c.req.query("tag"))?.name;
  return c.html(
    <Layout authed active="tags" title="Tags">
      <PageHero
        title="Tags"
        lede="Select a tag to manage it. Counts show how many items use each tag."
      />
      <CreateBar>
        <div class="grid gap-3 md:grid-cols-2 md:gap-6">
          <form method="post" class="grid min-w-0 grid-cols-[1fr_auto] gap-2" action="/admin/tags">
            <Input name="name" required maxlength="64" placeholder="New tag" aria-label="New tag" />
            <Button type="submit" name="action" value="create">
              Create
            </Button>
          </form>
          <form class="grid min-w-0 grid-cols-[1fr_auto] gap-2" action="/admin/tags" method="get">
            <Input
              name="q"
              type="search"
              value={query}
              placeholder={`Search ${all.length} tags`}
              aria-label="Search tags"
            />
            <Button type="submit" variant="ghost">
              Search
            </Button>
          </form>
        </div>
        <datalist id="tag-names">
          {all.map((t) => (
            <option value={t.name} />
          ))}
        </datalist>
        {selected && (
          <form
            method="post"
            action="/admin/tags"
            class="mt-5 grid items-center gap-3 border-t border-border pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
          >
            <input type="hidden" name="tag" value={selected} />
            <strong>{selected}</strong>
            <div class="min-w-0 flex-1">
              <Input
                name="name"
                maxlength="64"
                list="tag-names"
                placeholder="New or existing name"
                aria-label="New or existing name"
              />
            </div>
            <div class="flex flex-wrap gap-2 [&>button]:px-3">
              <Button type="submit" name="action" value="rename" variant="ghost">
                Rename
              </Button>
              <Button
                type="submit"
                name="action"
                value="merge"
                variant="ghost"
                onclick="return confirm('Merge this tag into the selected existing tag everywhere?')"
              >
                Merge
              </Button>
              <Button
                type="submit"
                name="action"
                value="delete"
                variant="danger"
                onclick="return confirm('Delete this tag from all shares?')"
              >
                Delete
              </Button>
            </div>
          </form>
        )}
        <div class="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-5">
          {(selected || query) && (
            <a href="/admin/tags" class="text-sm font-semibold text-primary">
              All tags
            </a>
          )}
          {!visible.length && <p class="text-sm text-text-muted">No matching tags.</p>}
          {visible.map((t) => (
            <a
              class={`max-w-full rounded-full px-3 py-1 text-sm hover:ring-1 hover:ring-primary ${selected === t.name ? "bg-primary text-white" : "bg-muted-bg"}`}
              href={
                "/admin/tags?" +
                new URLSearchParams({ tag: t.name, ...(query ? { q: query } : {}) })
              }
            >
              {t.name} · {t.uses}
            </a>
          ))}
        </div>
      </CreateBar>
    </Layout>,
  );
});

tagsAdmin.post("/tags", async (c) => {
  const f = await c.req.parseBody();
  const action = f.action;
  const home = "/admin/tags";
  const old = typeof f.tag === "string" ? f.tag : "";
  if (action === "delete") db.run(sql`delete from tags where name=${old}`);
  else {
    const parsed = tagName.safeParse(f.name);
    if (!parsed.success) return c.text("Enter a tag name.", 400);
    const name = parsed.data;
    const exists = db.get(sql`select name from tags where name=${name}`);
    if (action === "create") db.run(sql`insert or ignore into tags(name) values(${name})`);
    else if (action === "rename" && !exists)
      db.run(sql`update tags set name=${name} where name=${old}`);
    else if (action === "merge" && exists && old !== name)
      db.transaction(() => {
        db.run(sql`insert into resource_tags(kind,resource,tag,source) select kind,resource,${name},source from resource_tags where tag=${old}
 on conflict(kind,resource,tag) do update set source=excluded.source where (source='auto' and excluded.source!='auto') or (source='agent' and excluded.source='manual') or (source='dismissed' and excluded.source='manual')`);
        db.run(sql`delete from tags where name=${old}`);
      });
    else return c.text("Rename to an unused name or merge into another existing tag.", 400);
    return c.redirect(home + "?tag=" + encodeURIComponent(name));
  }
  return c.redirect(home);
});

tagsAdmin.post("/settings/auto-tags", async (c) => {
  if (process.env.AUTO_TAGS === "off") return c.text("Auto-tagging disabled", 400);
  const { action } = await c.req.parseBody();
  if (action === "retry") db.run(sql`update tag_jobs set status='pending' where status='failed'`);
  else if (action === "backfill")
    db.run(
      sql`insert or ignore into tag_jobs(kind,resource) select kind,id from ${resources} r where not restricted and not exists(select 1 from resource_tags t where t.kind=r.kind and t.resource=r.id and source!='dismissed')`,
    );
  else return c.text("Invalid action", 400);
  return c.redirect("/admin/settings#auto-tags");
});

tagsAdmin.on(["GET", "POST"], "/item-tags/:kind/:id", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { kind, id } = c.req.param();
  const f = c.req.method === "POST" ? await c.req.parseBody() : null;
  const row = db.all<Resource>(sql`select * from ${resources} where kind=${kind} and id=${id}`)[0];
  if (!row) return c.text("Item no longer available.", 404);
  if (f) {
    const action = f.action;
    if (typeof f.remove === "string")
      db.run(
        sql`update resource_tags set source='dismissed' where kind=${kind} and resource=${id} and tag=${f.remove}`,
      );
    else if (action === "queue" && !row.restricted && process.env.AUTO_TAGS !== "off")
      db.run(sql`insert or replace into tag_jobs(kind,resource) values(${kind},${id})`);
    else if (action === "add") {
      const name = tagName.safeParse(f.name);
      if (!name.success) return c.text("Enter a tag name.", 400);
      assign(kind, id, [name.data], "manual");
    } else if (action !== "refresh") return c.text("Invalid action", 400);
  }
  const tags = assigned(kind, id);
  const job = db.all<{ status: string }>(
    sql`select status from tag_jobs where kind=${kind} and resource=${id}`,
  )[0];
  return c.html(
    <>
      <template data-labels>
        <TagLabels names={tags.map((t) => t.tag)} />
      </template>
      <p class="mb-4 break-words text-sm text-text-muted">{row.title}</p>
      <form class="flex gap-2">
        <Input
          name="name"
          required
          maxlength="64"
          list="item-tag-options"
          placeholder="Choose or create a tag"
          aria-label="Tag name"
        />
        <datalist id="item-tag-options">
          {catalog()
            .filter((t) => !tags.some((a) => a.tag === t.name))
            .map((t) => (
              <option value={t.name} />
            ))}
        </datalist>
        <Button type="submit" name="action" value="add">
          Add
        </Button>
      </form>
      <form class="my-4 flex flex-wrap gap-2">
        {tags.length === 0 && <span class="text-sm text-text-muted">No tags yet</span>}
        {tags.map((t) => (
          <button
            type="submit"
            name="remove"
            value={t.tag}
            aria-label={`Remove ${t.tag} (${t.source})`}
            title={`Remove ${t.tag}`}
            class="cursor-pointer break-all rounded-full bg-muted-bg px-3 py-1 text-sm hover:text-danger"
          >
            {t.tag} <span class="text-xs text-text-muted">· {t.source}</span> ×
          </button>
        ))}
      </form>
      {!row.restricted && process.env.AUTO_TAGS !== "off" && (
        <form class="flex items-center gap-2 border-t border-border pt-3">
          {job?.status === "pending" ? (
            <>
              <span class="text-sm">Auto-tagging queued</span>
              <Button size="sm" variant="ghost" type="submit" name="action" value="refresh">
                Refresh
              </Button>
            </>
          ) : (
            <Button type="submit" variant="ghost" size="sm" name="action" value="queue">
              {job?.status === "failed" ? "Retry auto-tagging" : "Auto-tag"}
            </Button>
          )}
        </form>
      )}
    </>,
  );
});
