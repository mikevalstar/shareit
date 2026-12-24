import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth";

import {
  assign,
  assigned,
  catalog,
  groups,
  library,
  resources,
  tagList,
  tagName,
  type Resource,
} from "@/lib/tags";
import { Button } from "@/components/button";
import { TagIcon, IconChoices, validIcon } from "@/components/tag-icon";
import { TagLabels } from "@/components/item-tags";
import { Input } from "@/components/input";
import { TagManager, TagPicker, TaggedItems } from "@/views/pages/tags";
import { Layout } from "@/views/layout";

export const tagsApi = new Hono();
tagsApi.use("/tags/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
tagsApi.get("/tags", async (c) => c.json(await catalog()));
tagsApi.post("/tags", async (c) => {
  const name = tagName.safeParse(
    (await c.req.json<Record<string, unknown>>().catch(() => null))?.name,
  );
  if (!name.success) return c.json({ error: "Invalid tag name" }, 400);
  await db.run(sql`insert or ignore into tags(name) values(${name.data})`);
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
  const row = (
    await db.all<Resource>(sql`select * from ${resources} where kind=${kind} and slug=${slug}`)
  )[0];
  if (!row) return c.json({ error: "Share not found" }, 404);
  if (names) await assign(kind, row.id, names.data, "agent");
  return c.json({ tags: await assigned(kind, row.id) });
});

export const tagsAdmin = new Hono();
tagsAdmin.use("*", requireAuth);
tagsAdmin.get("/tags/icons", (c) => {
  const page = Number(c.req.query("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0) return c.text("Invalid page.", 400);
  return c.html(<IconChoices query={c.req.query("q") ?? ""} page={page} />);
});
tagsAdmin.get("/tags", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const all = await library();
  const sections = await groups();
  const selected = all.find((t) => t.name === c.req.query("tag"));
  const filter = c.req.query("group");
  const group = sections.find((g) => String(g.id) === filter);
  const items = c.req.query("items");
  if (items !== undefined) {
    const tag = all.find((t) => t.name === items);
    if (!tag && (items || (!group && filter !== "0"))) return c.notFound();
    const rows = await db.all<Resource & { albumSlug: string }>(sql`
      select r.*,a.slug albumSlug from ${resources} r
      left join photos p on r.kind='photos' and p.id=r.id left join albums a on a.id=p.album_id
      where exists(select 1 from resource_tags rt join tags t on t.name=rt.tag
        where rt.resource=r.id and rt.kind=r.kind and rt.source!='dismissed'
        and ${tag ? sql`t.name=${tag.name}` : sql`t.group_id is ${group?.id ?? null}`})
      order by r.created_at desc`);
    return c.html(
      <Layout authed active="tags" title="Tagged items">
        <TaggedItems rows={rows} title={tag?.name ?? group?.name ?? "Uncategorized"} />
      </Layout>,
    );
  }
  const counts = await db.all<{ id: number; total: number }>(sql`
    select coalesce(group_id,0) id, count(*) total from (
      select distinct group_id,kind,resource from resource_tags join tags on tag=name
      where source!='dismissed'
    ) group by group_id`);
  return c.html(
    <Layout authed active="tags" title="Tags">
      <TagManager
        all={all}
        sections={sections}
        counts={new Map(counts.map((row) => [row.id, row.total]))}
        selected={selected}
        query={c.req.query("q") ?? ""}
      />
    </Layout>,
  );
});

tagsAdmin.post("/tags/groups", async (c) => {
  const f = await c.req.parseBody();
  if (!validIcon(f.icon)) return c.text("Unknown icon.", 400);
  const list = await groups();
  const group = list.find((g) => String(g.id) === f.id);
  const icon = f.icon || group?.icon || "folder";
  if (f.id && !group) return c.text("Group no longer exists.", 400);
  if (f.action !== "save" && !(group && f.action === "delete"))
    return c.text("Invalid group action.", 400);
  if (group && f.action === "delete") {
    await db.run(sql`delete from tag_groups where id=${group.id}`);
  } else {
    const name = typeof f.name === "string" ? f.name.trim() : "";
    const color = typeof f.color === "string" ? f.color : "";
    if (!name || name.length > 64 || !/^#[0-9a-f]{6}$/i.test(color))
      return c.text("Choose a name and color.", 400);
    if (
      name.toLowerCase() === "uncategorized" ||
      list.some((g) => g.id !== group?.id && g.name.toLowerCase() === name.toLowerCase())
    )
      return c.text("That group name is already in use.", 400);
    const order = list.filter((g) => g.id !== group?.id).map((g) => g.id);
    const position = Number(f.position);
    if (!Number.isInteger(position) || position < 0 || position > order.length)
      return c.text("Invalid position.", 400);
    await db.transaction(async (tx) => {
      if (group)
        await tx.run(
          sql`update tag_groups set name=${name},icon=${icon},color=${color} where id=${group.id}`,
        );
      const id =
        group?.id ??
        (
          await tx.all<{ id: number }>(
            sql`insert into tag_groups(name,icon,color,position) values(${name},${icon},${color},${position}) returning id`,
          )
        )[0]!.id;
      order.splice(position, 0, id);
      for (const [i, id] of order.entries())
        await tx.run(sql`update tag_groups set position=${i} where id=${id}`);
    });
  }
  return c.redirect("/admin/tags");
});

tagsAdmin.post("/tags", async (c) => {
  const f = await c.req.parseBody();
  const action = f.action;
  const home = "/admin/tags";
  if (!validIcon(f.icon)) return c.text("Unknown icon.", 400);
  const old = typeof f.tag === "string" ? f.tag : "";
  if (action === "favorite") {
    await db.run(sql`update tags set favorite=not favorite where name=${old}`);
    return c.redirect(home);
  }
  const groupId = Number(f.groupId ?? 0);
  if (groupId !== 0 && !(await groups()).some((g) => g.id === groupId))
    return c.text("Choose an existing group.", 400);
  if (action === "move") {
    const names = Array.isArray(f["tags[]"]) ? f["tags[]"] : [f["tags[]"]];
    if (!names.every((n) => typeof n === "string")) return c.text("Select tags first.", 400);
    await db.run(sql`update tags set group_id=${groupId || null} where name in ${names}`);
    return c.redirect(home);
  }
  if (action === "delete") await db.run(sql`delete from tags where name=${old}`);
  else {
    const parsed = tagName.safeParse(f.name);
    if (!parsed.success) return c.text("Enter a tag name.", 400);
    const name = parsed.data;
    const [exists] = await db.all(sql`select name from tags where name=${name}`);
    if (action === "create" && !exists)
      await db.run(
        sql`insert into tags(name,icon,group_id) values(${name},${f.icon || null},${groupId || null})`,
      );
    else if (action === "save" && (!exists || name === old))
      await db.run(
        sql`update tags set name=${name},icon=${f.icon || null},group_id=${groupId || null} where name=${old}`,
      );
    else if (action === "rename" && !exists)
      await db.run(sql`update tags set name=${name} where name=${old}`);
    else if (action === "merge" && exists && old !== name)
      await db.transaction(async (tx) => {
        await tx.run(sql`insert into resource_tags(kind,resource,tag,source) select kind,resource,${name},source from resource_tags where tag=${old}
 on conflict(kind,resource,tag) do update set source=excluded.source where (source='auto' and excluded.source!='auto') or (source='agent' and excluded.source='manual') or (source='dismissed' and excluded.source='manual')`);
        await tx.run(sql`delete from tags where name=${old}`);
      });
    else return c.text("Rename to an unused name or merge into another existing tag.", 400);
    if (action === "save" || action === "create") return c.redirect(home);
    return c.redirect(home + "?tag=" + encodeURIComponent(name));
  }
  return c.redirect(home);
});

tagsAdmin.post("/settings/auto-tags", async (c) => {
  if (process.env.AUTO_TAGS === "off") return c.text("Auto-tagging disabled", 400);
  const { action } = await c.req.parseBody();
  if (action === "retry")
    await db.run(sql`update tag_jobs set status='pending' where status='failed'`);
  else if (action === "backfill")
    await db.run(
      sql`insert or ignore into tag_jobs(kind,resource) select kind,id from ${resources} r where not restricted and not exists(select 1 from resource_tags t where t.kind=r.kind and t.resource=r.id and source!='dismissed')`,
    );
  else return c.text("Invalid action", 400);
  return c.redirect("/admin/settings#auto-tags");
});

tagsAdmin.on(["GET", "POST"], "/item-tags/:kind/:id", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { kind, id } = c.req.param();
  const f = c.req.method === "POST" ? await c.req.parseBody() : null;
  const row = (
    await db.all<Resource>(sql`select * from ${resources} where kind=${kind} and id=${id}`)
  )[0];
  if (!row) return c.text("Item no longer available.", 404);
  if (f) {
    const action = f.action;
    if (typeof f.remove === "string")
      await db.run(
        sql`update resource_tags set source='dismissed' where kind=${kind} and resource=${id} and tag=${f.remove}`,
      );
    else if (action === "queue" && !row.restricted && process.env.AUTO_TAGS !== "off")
      await db.run(sql`insert or replace into tag_jobs(kind,resource) values(${kind},${id})`);
    else if (action === "add") {
      const name = tagName.safeParse(f.name);
      if (!name.success) return c.text("Enter a tag name.", 400);
      await assign(kind, id, [name.data], "manual");
    } else if (action !== "refresh") return c.text("Invalid action", 400);
  }
  const all = await library();
  const byName = new Map(all.map((t) => [t.name, t.resolvedIcon]));
  const tags = (await assigned(kind, id)).map((t) => ({ ...t, icon: byName.get(t.tag) ?? null }));
  const job = (
    await db.all<{ status: string }>(
      sql`select status from tag_jobs where kind=${kind} and resource=${id}`,
    )
  )[0];
  return c.html(
    <>
      <template data-labels>
        <TagLabels labels={tags} />
      </template>
      <p class="mb-4 break-words text-sm text-text-muted">{row.title}</p>
      <form class="flex gap-2">
        <Input
          name="name"
          required
          maxlength="64"
          autocomplete="off"
          placeholder="Choose or create a tag"
          aria-label="Tag name"
        />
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
            <TagIcon name={t.icon} /> {t.tag}{" "}
            <span class="text-xs text-text-muted">· {t.source}</span> ×
          </button>
        ))}
      </form>
      <TagPicker
        all={all.filter((t) => !tags.some((a) => a.tag === t.name))}
        sections={await groups()}
      />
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
