import { asc, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { bundledLanguages, type BundledLanguage, codeToTokens } from "shiki";
import { db, schema } from "@/db";
import { escapeHtml } from "./format";
import { plainText } from "./markdown";

function text(value: string, limit: number) {
  const chars = Array.from(value.replace(/\p{Cc}/gu, " "));
  return escapeHtml(
    chars.length > limit ? chars.slice(0, limit - 1).join("") + "…" : chars.join(""),
  );
}

async function pollThumbnail(id: string) {
  // Read title, rankings and distinct voter count from the same snapshot.
  const rows = await db.all<{ title: string; content: string; votes: number; voters: number }>(sql`
    SELECT p.title, o.content, count(v.voter_id) AS votes,
      (SELECT count(DISTINCT voter_id) FROM poll_votes WHERE poll_id = ${id}) AS voters
    FROM polls p JOIN poll_options o ON o.poll_id = p.id
    LEFT JOIN poll_votes v ON v.option_id = o.id
    WHERE p.id = ${id}
    GROUP BY o.id, o.position, o.content, p.title
    ORDER BY votes DESC, o.position ASC
    LIMIT 3`);
  if (!rows.length) return null;
  const title = text(rows[0]!.title, 22);
  const top = rows.map(({ content, votes, voters }) => ({
    content,
    pct: voters ? Math.round((100 * votes) / voters) : 0,
  }));
  return {
    revision: JSON.stringify([title, top]),
    render: () => renderCard(pollCard(title, top)),
  };
}

function pollCard(title: string, top: { content: string; pct: number }[]) {
  const bars = top.map(({ content, pct }, i) => {
    const color = ["#2563eb", "#078579", "#9c55c1"][i];
    return `<g transform="translate(18 ${61 + i * 49})">
      <svg width="270" height="31"><text y="22" font-size="23">${text(plainText(content) || "—", 20)}</text></svg>
      <text x="348" y="22" text-anchor="end" font-size="22" font-weight="bold">${pct}%</text>
      <rect y="30" width="348" height="10" rx="5" fill="#dce4f4"/>
      <rect y="30" width="${3.48 * pct}" height="10" rx="5" fill="${color}"/>
    </g>`;
  });
  return `<rect width="384" height="216" fill="#f3f6ff"/>
    <rect width="384" height="52" fill="#203969"/>
    <text x="17" y="35" font-weight="bold" font-size="25" fill="white">${title}</text>
    ${bars.join("")}`;
}

async function snippetThumbnail(id: string) {
  const f = schema.snippetFiles;
  const file = await db
    .select({
      filename: f.filename,
      language: f.language,
      source: sql<string>`substr(${f.content}, 1, 1024)`,
      count: sql<number>`count(*) over ()`,
    })
    .from(f)
    .where(eq(f.snippetId, id))
    .orderBy(asc(f.position))
    .limit(1)
    .get();
  if (!file) return null;
  const lang = file.language || file.filename.split(".").slice(1).pop() || "text";
  const code = file.source
    .trimStart()
    .replaceAll("\t", "  ")
    .split(/\r?\n/, 5)
    .map((line) => {
      const chars = Array.from(line);
      return chars.length > 25 ? chars.slice(0, 24).join("") + "…" : line;
    })
    .join("\n");
  return {
    revision: JSON.stringify([lang, code, file.count]),
    render: async () => renderCard(await snippetCard(lang, code, file.count)),
  };
}

async function snippetCard(lang: string, code: string, count: number) {
  const key = lang.toLowerCase();
  const { tokens } = await codeToTokens(code, {
    lang: Object.hasOwn(bundledLanguages, key) ? (key as BundledLanguage) : "text",
    theme: "github-dark-default",
  }).catch(() => codeToTokens(code, { lang: "text", theme: "github-dark-default" }));
  const lines = tokens.map((line, i) => {
    const spans = line
      .map(
        (token) => `<tspan fill="${token.color ?? "#d9e2fc"}">${text(token.content, 32)}</tspan>`,
      )
      .join("");
    return `<text y="${78 + i * 30}" font-family="monospace" font-size="21" xml:space="preserve"><tspan x="14" fill="#7484a1">${i + 1}</tspan><tspan x="43">${spans}</tspan></text>`;
  });
  return `<rect width="384" height="216" fill="#101827"/>
    <rect width="384" height="49" fill="#233150"/>
    <svg width="252" height="49"><text x="16" y="33" fill="#95e5e6" font-size="23" font-weight="bold">${text(lang.toUpperCase(), 14)}</text></svg>
    <text x="367" y="32" fill="#d3dbed" text-anchor="end" font-size="20">${count} file${count === 1 ? "" : "s"}</text>
    ${lines.join("")}`;
}

export function textThumbnail(kind: "snippet" | "poll", id: string) {
  return kind === "poll" ? pollThumbnail(id) : snippetThumbnail(id);
}

function renderCard(card: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216" font-family="sans-serif" fill="#172c52">${card}</svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}
