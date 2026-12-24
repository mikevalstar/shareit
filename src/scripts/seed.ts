import { eq } from "drizzle-orm";
import { lstat } from "node:fs/promises";

const env = process.env;
if (
  (env.STORAGE_BACKEND === "r2") !== !!env.TURSO_DB_URL ||
  env.SHAREIT_WORKTREE !== "1" ||
  env.NODE_ENV !== "development" ||
  !env.PORT ||
  env.PUBLIC_URL !== `http://127.0.0.1:${env.PORT}` ||
  env.DB_PATH !== "./data/worktree.db" ||
  env.UPLOAD_DIR !== "./uploads" ||
  env.INBOX_DIR !== "./uploads/inbox"
) {
  throw new Error("Seed only a generated development environment. Run bun run worktree:setup.");
}
for (const path of ["data", env.DB_PATH, "uploads", "uploads/inbox"]) {
  if ((await lstat(path, { throwIfNoEntry: false }))?.isSymbolicLink()) {
    throw new Error(`Refusing to seed through symlink: ${path}`);
  }
}

const { db, schema: s } = await import("@/db");
const { addPhoto } = await import("@/lib/photos");
const { putFile } = await import("@/lib/storage");
await import("./migrate");
async function put(path: string, text: string) {
  await putFile(path, text);
  return Buffer.byteLength(text);
}
const key = "worktree_seed_v1";
const ago = (days: number) => new Date(Date.now() - days * 86400000);

await db.transaction(async (tx) => {
  if (await tx.select().from(s.settings).where(eq(s.settings.key, key)).get()) return;

  const notes = "Lake loop packing list\n\n- Water filter\n- Headlamp\n- Tripod\n";
  const html = (title: string, body: string) =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><main><h1>${title}</h1><p>${body}</p></main>`;
  const plan = html(
    "Weekend itinerary",
    "Meet at the north dock at 08:30. Follow the ridge trail to the lookout for lunch.",
  );
  const site = html(
    "Field notes",
    "Three days along the coast. The lighthouse trail was the highlight.",
  );
  const filePath = "uploads/packing.txt";
  const planPath = "uploads/inbox/plans/weekend23456.html";
  const sitePath = "uploads/sites/field-notes/index.html";

  await tx
    .insert(s.shortlinks)
    .values([
      {
        id: "guide",
        slug: "guide",
        title: "Field notes",
        target: env.PUBLIC_URL + "/sites/field-notes/",
        description: "Read the coastal trip report",
        createdAt: ago(6),
      },
      {
        id: "docs",
        slug: "bun-docs",
        title: "Bun documentation",
        target: "https://bun.sh/docs",
        createdAt: ago(4),
      },
      {
        id: "archive",
        slug: "old-map",
        title: "Last season’s trail map",
        target: "https://example.org/",
        expiresAt: ago(2),
        createdAt: ago(12),
      },
    ])
    .run();
  await tx
    .insert(s.sites)
    .values({
      id: "field-notes",
      slug: "field-notes",
      filename: "field-notes.zip",
      fileCount: 1,
      size: await put(sitePath, site),
      createdAt: ago(7),
    })
    .run();
  await tx
    .insert(s.plans)
    .values({
      id: "weekend",
      slug: "weekend23456",
      title: "Weekend itinerary",
      storagePath: planPath,
      size: await put(planPath, plan),
      createdAt: ago(3),
    })
    .run();
  await tx
    .insert(s.files)
    .values({
      id: "packing",
      slug: "packing",
      filename: "packing-list.txt",
      description: "Gear for two nights on the trail",
      mime: "text/plain",
      storagePath: filePath,
      size: await put(filePath, notes),
      createdAt: ago(4),
    })
    .run();
  for (const [id, note, days] of [
    ["ferry", "Last ferry leaves at 17:30.", 1],
    ["weather", "Rain expected on Sunday.", 3],
  ] as const) {
    const storagePath = `uploads/inbox/${id}.txt`;
    await tx
      .insert(s.inbox)
      .values({
        id,
        filename: id + ".txt",
        note,
        mime: "text/plain",
        storagePath,
        size: await put(storagePath, note),
        createdAt: ago(days),
        readAt: days > 1 ? ago(2) : null,
      })
      .run();
  }

  await tx
    .insert(s.snippets)
    .values({
      id: "distance",
      slug: "distance",
      title: "Trail distances",
      description: "Convert kilometres to miles",
      createdAt: ago(5),
    })
    .run();
  await tx
    .insert(s.snippetFiles)
    .values([
      {
        id: "convert",
        snippetId: "distance",
        filename: "distance.ts",
        language: "typescript",
        content: "export const miles = (km: number) => km * 0.621371;",
      },
      {
        id: "usage",
        snippetId: "distance",
        filename: "README.md",
        language: "markdown",
        content: "# Trail distances\n\nCall `miles(12)` for the lake loop.",
        position: 1,
      },
    ])
    .run();

  await tx
    .insert(s.albums)
    .values({
      id: "outdoors",
      slug: "outdoors",
      title: "From lake to coast",
      description: "Three stops after sunset",
      createdAt: ago(6),
    })
    .run();
  for (const filename of ["lake.webp", "coast.webp", "night.webp"]) {
    await addPhoto(
      "outdoors",
      new File([Bun.file("public/" + filename)], filename, { type: "image/webp" }),
      tx,
    );
  }

  const voters = ["Sam", "Avery", "Robin", "Jo"];
  await tx
    .insert(s.voters)
    .values(voters.map((name) => ({ id: name, name, createdAt: ago(4) })))
    .run();
  for (const [id, title, options] of [
    ["trail", "Which hike should we take?", ["Lake loop", "Ridge trail", "Lighthouse walk"]],
    ["lunch", "Where should we stop for lunch?", ["North dock", "Lookout"]],
  ] as const) {
    await tx
      .insert(s.polls)
      .values({ id, slug: id, title, createdAt: ago(4), closesAt: id === "lunch" ? ago(1) : null })
      .run();
    await tx
      .insert(s.pollOptions)
      .values(
        options.map((content, position) => ({ id: id + position, pollId: id, content, position })),
      )
      .run();
    await tx
      .insert(s.pollVotes)
      .values(
        voters.map((voterId, i) => ({
          pollId: id,
          optionId: id + (i % options.length),
          voterId,
          createdAt: ago(3 - i / 2),
        })),
      )
      .run();
  }

  for (const [kind, resource, tag] of [
    ["links", "docs", "typescript"],
    ["snippets", "distance", "typescript"],
    ["albums", "outdoors", "photography"],
    ["polls", "trail", "hiking"],
    ["files", "packing", "hiking"],
    ["plans", "weekend", "itinerary"],
    ["sites", "field-notes", "travel"],
  ] as const) {
    await tx.insert(s.resourceTags).values({ kind, resource, tag, source: "manual" }).run();
  }
  const browser =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
  const visitors = [
    {
      ip: "192.0.2.10",
      userAgent: browser,
      country: "CA",
      region: "Ontario",
      city: "Toronto",
      lat: 43.65,
      lon: -79.38,
    },
    {
      ip: "192.0.2.24",
      userAgent: browser,
      country: "CA",
      region: "Quebec",
      city: "Montréal",
      lat: 45.5,
      lon: -73.57,
    },
    {
      ip: "198.51.100.7",
      userAgent: browser,
      country: "GB",
      region: "England",
      city: "London",
      lat: 51.51,
      lon: -0.13,
    },
    {
      ip: "198.51.100.90",
      userAgent: browser,
      country: "JP",
      region: "Tokyo",
      city: "Tokyo",
      lat: 35.68,
      lon: 139.69,
    },
    {
      ip: "203.0.113.5",
      userAgent: "Slackbot-LinkExpanding 1.0",
      country: "US",
      region: "Virginia",
      city: "Ashburn",
      lat: 39.04,
      lon: -77.49,
    },
    { ip: "203.0.113.77", userAgent: browser },
  ];
  for (const [kind, resourceId, action, count] of [
    ["shortlink", "guide", "visit", 21],
    ["album", "outdoors", "view", 14],
    ["poll", "trail", "view", 9],
    ["file", "packing", "download", 5],
    ["snippet", "distance", "view", 12],
    ["plan", "weekend", "view", 4],
    ["site", "field-notes", "view", 24],
  ] as const) {
    await tx
      .insert(s.events)
      .values(
        Array.from({ length: count }, (_, i) => ({
          kind,
          resourceId,
          action,
          createdAt: ago((i / count) ** 2 * 3),
          ...visitors[i % visitors.length],
        })),
      )
      .run();
  }
  await tx.insert(s.settings).values({ key, value: "complete" }).run();
});
console.log(
  `Worktree ready at ${env.PUBLIC_URL}. Run bun dev and sign in with WORKTREE_PASSWORD from .env.`,
);
