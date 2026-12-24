import { asc, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { bundledLanguages, type BundledLanguage, codeToTokens } from "shiki";
import { db, schema } from "@/db";
import { escapeHtml } from "./format";
import { plainText } from "./markdown";
import { loadOptions, loadTally } from "./polls";

function text(value: string, limit: number) {
  const chars = Array.from(value.replace(/\p{Cc}/gu, " "));
  return escapeHtml(
    chars.length > limit ? chars.slice(0, limit - 1).join("") + "…" : chars.join(""),
  );
}

async function pollCard(id: string) {
  const poll = await db
    .select({ title: schema.polls.title })
    .from(schema.polls)
    .where(eq(schema.polls.id, id))
    .get();
  if (!poll) return null;
  const { counts, voters } = await loadTally(id);
  const top = (await loadOptions(id))
    .map((o) => ({ content: o.content, votes: counts.get(o.id) ?? 0 }))
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 3);
  const bars = top.map(({ content, votes }, i) => {
    const pct = voters ? Math.round((100 * votes) / voters) : 0;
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
    <text x="17" y="35" font-weight="bold" font-size="25" fill="white">${text(poll.title, 22)}</text>
    ${bars.join("")}`;
}

async function snippetCard(id: string) {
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
    <text x="367" y="32" fill="#d3dbed" text-anchor="end" font-size="20">${file.count} file${file.count === 1 ? "" : "s"}</text>
    ${lines.join("")}`;
}

export async function textThumbnail(kind: "snippet" | "poll", id: string): Promise<Buffer | null> {
  const card = kind === "poll" ? pollCard(id) : await snippetCard(id);
  if (!card) return null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216" font-family="sans-serif" fill="#172c52">${card}</svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}
