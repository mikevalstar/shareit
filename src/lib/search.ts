import { and, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { fullUrl, siteUrl } from "./config";
import type { PageQuery } from "./pagination";

export const shareKinds = {
  links: "shortlink",
  files: "file",
  sites: "site",
  snippets: "snippet",
  plans: "plan",
  polls: "poll",
  albums: "album",
} as const;
type Kind = keyof typeof shareKinds;
type Hit = {
  kind: Kind;
  resource: string;
  slug: string;
  label: string;
  tags: string;
  dated: number;
  expires_at: number | null;
};
type Filters = { type?: string; tag?: string; after?: string; before?: string };

export const searchTokens = /(?:[^\s"]+|"[^"]*")+/g;
export const filterPrefix = /^(type|tag|after|before):/i;

function parse(q: string, filters: Filters) {
  const terms: string[] = [];
  const tags: string[] = [];
  let { type, after, before } = filters;
  if (filters.tag !== undefined) tags.push(filters.tag);
  // Quoting keeps spaces in a phrase or tag. Never pass user operators through to MATCH.
  for (const token of q.match(searchTokens) ?? []) {
    const field = filterPrefix.exec(token);
    const value = token.slice(field?.[0].length ?? 0).replaceAll('"', "");
    switch (field?.[1]?.toLowerCase()) {
      case "type":
        type = value;
        break;
      case "tag":
        tags.push(value);
        break;
      case "after":
        after = value;
        break;
      case "before":
        before = value;
        break;
      default:
        if (value) terms.push(value);
    }
  }
  return {
    terms: [...new Set(terms)],
    tags: tags.map((t) => t.trim().toLowerCase()),
    type: type?.toLowerCase(),
    after,
    before,
  };
}

function invalid(error: string) {
  return { items: [] as Hit[], total: 0, error };
}

export function searchShares(pq: PageQuery, filters: Filters = {}, scope?: Kind) {
  if (pq.q.length > 2048 || pq.q.includes("\0"))
    return invalid("Use a search of at most 2,048 characters.");
  const { terms, tags, type, after, before } = parse(pq.q, filters);
  if (terms.length + tags.length > 32) return invalid("Use up to 32 search terms and tags.");
  const conditions: SQL[] = [];
  if (scope) conditions.push(sql`kind=${scope}`);
  if (type !== undefined) {
    const kind = (Object.keys(shareKinds) as Kind[]).find(
      (k) => k === type || k.slice(0, -1) === type || shareKinds[k] === type,
    );
    if (type === "image") conditions.push(sql`kind='files' AND details LIKE 'image/%'`);
    else if (kind) conditions.push(sql`kind=${kind}`);
    else return invalid("Choose link, file, image, site, snippet, plan, poll or album.");
  }
  if (
    ![after, before].every((value) => value === undefined || z.iso.date().safeParse(value).success)
  )
    return invalid("Enter dates as YYYY-MM-DD.");
  if (after && before && after >= before)
    return invalid("The start date must precede the end date.");
  if (after) conditions.push(sql`dated>=${Date.parse(after) / 1000}`);
  if (before) conditions.push(sql`dated<${Date.parse(before) / 1000}`);
  for (const tag of tags) {
    if (!tag || tag.length > 64 || /[\r\n]/.test(tag))
      return invalid("Enter a tag of 1–64 characters.");
    conditions.push(
      sql`EXISTS (SELECT 1 FROM resource_tags t WHERE t.kind=d.kind AND t.resource=d.resource AND t.tag=${tag} AND t.source!='dismissed')`,
    );
  }

  const phrases: string[] = [];
  const weights: SQL[] = [];
  for (const term of terms) {
    // Match pasted share URLs without storing the deployment origin in the index.
    if (term.startsWith(siteUrl + "/")) {
      const slug = term
        .slice(siteUrl.length + 1)
        .split("/")
        .filter(Boolean)
        .pop()
        ?.replace(/\.html$/, "");
      const kind =
        slug &&
        (Object.keys(shareKinds) as Kind[]).find((k) => fullUrl(shareKinds[k], slug) === term);
      if (kind) {
        conditions.push(sql`((kind=${kind} AND slug=${slug}) OR instr(details,${term})>0)`);
        weights.push(sql`CASE WHEN kind=${kind} AND slug=${slug} THEN 4 ELSE 1 END`);
        continue;
      }
    }
    // Trigrams need three code points. Shorter terms still match literally, including % and _.
    if ([...term].length >= 3) phrases.push('"' + term.replaceAll('"', '""') + '"');
    else
      conditions.push(
        sql`instr(lower(concat_ws(char(10),label,slug,tags,description,details)),lower(${term}))>0`,
      );
    weights.push(sql`CASE WHEN instr(lower(label),lower(${term})) OR instr(lower(slug),lower(${term})) THEN 4
      WHEN instr(lower(tags),lower(${term})) THEN 3
      WHEN instr(lower(description),lower(${term})) THEN 2 ELSE 1 END`);
  }
  if (phrases.length)
    conditions.push(
      sql`id IN (SELECT rowid FROM share_fts WHERE share_fts MATCH ${phrases.join(" AND ")})`,
    );
  const where = conditions.length ? sql`WHERE ${and(...conditions)}` : sql.empty();
  const text = terms.join(" ");
  const rank = terms.length
    ? sql`(label=${text} COLLATE NOCASE OR slug=${text} COLLATE NOCASE) DESC,
    (${sql.join(weights, sql` + `)}) DESC,`
    : sql.empty();
  const total = db.all<{ n: number }>(sql`SELECT count(*) n FROM search_items d ${where}`)[0]!.n;
  const items =
    db.all<Hit>(sql`SELECT kind,resource,slug,label,tags,dated,expires_at FROM search_items d ${where}
    ORDER BY ${rank} dated DESC,id DESC LIMIT ${pq.limit} OFFSET ${pq.offset}`);
  return { items, total, error: undefined };
}

// The individual admin lists need their native rows, in search order.
export function sharePage<T extends { id: string }>(
  pq: PageQuery,
  kind: Kind,
  load: (ids: string[]) => T[],
) {
  const { items, total, error } = searchShares(pq, {}, kind);
  const ids = items.map((item) => item.resource);
  const rows = new Map((ids.length ? load(ids) : []).map((row) => [row.id, row]));
  return { total, error, rows: ids.map((id) => rows.get(id)!) };
}
