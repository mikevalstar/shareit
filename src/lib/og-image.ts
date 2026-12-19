import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import sharp from "sharp";

const font = (file: string) =>
  Bun.file(new URL(`../assets/fonts/${file}`, import.meta.url)).arrayBuffer();

const fonts = Promise.all([
  font("dm-sans-latin-400-normal.woff"),
  font("dm-sans-latin-600-normal.woff"),
  font("dm-serif-display-latin-400-normal.woff"),
]).then(([sans, sansBold, serif]) => [
  { name: "DM Sans", data: sans, weight: 400 as const, style: "normal" as const },
  { name: "DM Sans", data: sansBold, weight: 600 as const, style: "normal" as const },
  { name: "DM Serif Display", data: serif, weight: 400 as const, style: "normal" as const },
]);

/* satori takes React-shaped element objects; hono/jsx nodes aren't compatible. */
type Node = { type: string; props: { style?: Record<string, string | number>; children?: Child } };
type Child = Node | string | (Node | string)[];

const el = (type: string, style: Record<string, string | number>, children?: Child): Node => ({
  type,
  props: { style, children },
});

type PollOption = { label: string; count: number };

export type PollCard = {
  title: string;
  options: PollOption[];
  footer: string;
};

export type PollResultsCard = PollCard & { eyebrow: string; voters: number };

const W = 1200;
const H = 630;
const MAX_OPTIONS = 4;
const INK = "#122445";
const BLUE = "#214ecb";

// The renderers work with PNG. Decode each WebP landscape only once.
const artwork = new Map<string, Promise<Buffer>>();
async function backdrop(name: "lake" | "night") {
  let image = artwork.get(name);
  if (!image) {
    image = sharp(fileURLToPath(new URL(`../../public/${name}.webp`, import.meta.url)))
      .resize(W)
      .png()
      .toBuffer();
    artwork.set(name, image);
  }
  return image;
}

function optionRow(o: PollOption, max: number, value: string): Node {
  // Satori paints the absolute bar over static text. Position both text layers above it.
  const leads = o.count === max && o.count > 0;
  const ink = leads ? "white" : INK;
  return el(
    "div",
    {
      display: "flex",
      position: "relative",
      alignItems: "center",
      height: 54,
      flexShrink: 0,
      borderRadius: 14,
      backgroundColor: "#ffffff",
      overflow: "hidden",
    },
    [
      el("div", {
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width: `${Math.round((o.count / max) * 100)}%`,
        backgroundColor: leads ? BLUE : "#dce7ff",
      }),
      el(
        "div",
        {
          display: "block",
          flexGrow: 1,
          minWidth: 0,
          position: "relative",
          padding: "0 22px",
          fontSize: 28,
          color: ink,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        },
        o.label,
      ),
      el(
        "div",
        {
          display: "flex",
          flexShrink: 0,
          position: "relative",
          padding: "0 22px",
          fontSize: 28,
          fontWeight: 600,
          color: ink,
        },
        value,
      ),
    ],
  );
}

function frame(eyebrow: string, title: string, rows: Node[], footer: string, height?: number) {
  return el(
    "div",
    {
      width: W,
      ...(height ? { height } : { minHeight: H }),
      display: "flex",
      flexDirection: "column",
      padding: "48px 64px",
      color: INK,
      fontFamily: "DM Sans",
      backgroundImage:
        "linear-gradient(to right, #fdedd8 0%, #fdedd8 46%, rgba(253,237,216,0) 82%)",
    },
    [
      el(
        "div",
        {
          display: "flex",
          fontSize: 22,
          letterSpacing: 4,
          fontWeight: 600,
          color: BLUE,
          textTransform: "uppercase",
        },
        eyebrow,
      ),
      el(
        "div",
        {
          display: "block",
          width: 1030,
          marginTop: 16,
          fontFamily: "DM Serif Display",
          fontSize: title.length > 40 ? 52 : 62,
          lineHeight: 1.08,
          lineClamp: 2,
          wordBreak: "break-word",
        },
        title,
      ),
      el("div", { display: "flex", marginTop: 16, fontSize: 24, color: INK }, footer),
      el(
        "div",
        { display: "flex", flexDirection: "column", width: 700, marginTop: 30, gap: 12 },
        rows,
      ),
    ],
  );
}

/* Without a height, satori sizes the image to its content. */
async function toPng(
  tree: Node,
  height?: number,
  scene: "lake" | "night" = "lake",
): Promise<Uint8Array<ArrayBuffer>> {
  // satori's element type is React's; our plain objects match its runtime shape.
  const svg = await satori(
    tree as unknown as Parameters<typeof satori>[0],
    {
      width: W,
      ...(height ? { height } : {}),
      fonts: await fonts,
    } as Parameters<typeof satori>[1],
  );
  const overlay = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render();
  const png = await sharp({
    create: {
      width: W,
      height: overlay.height,
      channels: 3,
      background: scene === "lake" ? "#fdedd8" : "#08204d",
    },
  })
    .composite([{ input: await backdrop(scene), gravity: "south" }, { input: overlay.asPng() }])
    .png()
    .toBuffer();
  return new Uint8Array(png);
}

/* Link preview: fixed 1200×630, first few options in poll order. */
export function renderPollCard(card: PollCard) {
  const max = Math.max(1, ...card.options.map((o) => o.count));
  const shown = card.options.slice(0, MAX_OPTIONS);
  const more = card.options.length - shown.length;
  const rows = shown.map((o) => optionRow(o, max, String(o.count)));
  if (more > 0) {
    rows.push(
      el(
        "div",
        { display: "flex", fontSize: 24, opacity: 0.8 },
        `+ ${more} more option${more === 1 ? "" : "s"}`,
      ),
    );
  }
  return toPng(frame("Poll · ShareIt", card.title, rows, card.footer, H), H);
}

/* Announcement image: every option, ranked by votes, tall enough to fit them all. */
export function renderPollResults(card: PollResultsCard) {
  const ranked = [...card.options].sort((a, b) => b.count - a.count);
  const max = Math.max(1, ...ranked.map((o) => o.count));
  const rows = ranked.map((o) => {
    const pct = card.voters ? Math.round((o.count / card.voters) * 100) : 0;
    return optionRow(o, max, `${o.count} · ${pct}%`);
  });
  return toPng(frame(card.eyebrow, card.title, rows, card.footer));
}

export function renderSnippetCard(title: string, fileCount: number) {
  return toPng(
    el(
      "div",
      {
        display: "flex",
        width: W,
        height: H,
        padding: "72px 100px",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        backgroundImage: "linear-gradient(to bottom, #08204d 36%, rgba(8,32,77,0) 46%)",
        color: "white",
        fontFamily: "DM Sans",
      },
      [
        el(
          "div",
          {
            display: "flex",
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: "#99f6e4",
          },
          "Code snippet · ShareIt",
        ),
        el(
          "div",
          {
            display: "block",
            textAlign: "center",
            maxWidth: 960,
            marginTop: 24,
            fontFamily: "DM Serif Display",
            fontSize: title.length > 40 ? 58 : 78,
            lineClamp: 2,
            lineHeight: 1.1,
            wordBreak: "break-word",
          },
          title.slice(0, 200),
        ),
        el(
          "div",
          { display: "flex", marginTop: 24, fontSize: 28, color: "#dbeafe" },
          `${fileCount} ${fileCount === 1 ? "file" : "files"}`,
        ),
      ],
    ),
    H,
    "night",
  );
}
