import { startVideoWorker } from "@/lib/video-worker";
import { runTagJob, validateUploadTags } from "./lib/tags";
import { searchApi } from "./routes/search";
import { tagsAdmin, tagsApi } from "./routes/tags";
import { Hono } from "hono";
import { serveStatic } from "@hono/bun";
import { createSession, destroySession, isAuthed, verifyPassword } from "./lib/auth";
import { siteUrl } from "./lib/config";
import { rateLimit } from "./lib/rate-limit";
import { requireShareKey } from "./lib/share-key";
import { cleanExpiredSites } from "./lib/sites";
import { networkKey, trustedClient } from "./lib/track";
import { admin } from "./routes/admin";
import { albumApi, albumPublic, albumsAdmin } from "./routes/albums";
import { fileApi, filePublic, filesAdmin } from "./routes/files";
import { inboxAdmin, inboxPublic } from "./routes/inbox";
import { planApi, planPublic, plansAdmin } from "./routes/plans";
import { pollApi, pollPublic, pollsAdmin } from "./routes/polls";
import { linkApi, shortlinkPublic, shortlinksAdmin } from "./routes/shortlinks";
import { siteApi, sitePublic, sitesAdmin } from "./routes/sites";
import { snippetApi, snippetPublic, snippetsAdmin } from "./routes/snippets";
import { videoPublic } from "./routes/videos";
import { visitorsAdmin } from "./routes/visitors";
import { Home, Login } from "./views/pages";

const app = new Hono();

app.use(
  "/static/*",
  serveStatic({ root: "./public", rewriteRequestPath: (p) => p.replace(/^\/static/, "") }),
);

app.get("/apple-touch-icon.png", serveStatic({ path: "./public/icon-180.png" }));

app.get("/", async (c) => c.html(<Home authed={await isAuthed(c)} />));

// Register only the published guides. No request path is used to read from disk.
async function agentAsset(file: string) {
  const template = await Bun.file(new URL(`./assets/${file}`, import.meta.url)).text();
  return template.replaceAll("{{SITE_URL}}", () => siteUrl);
}

const guides = [
  "search",
  "tags",
  "plans",
  "polls",
  "albums",
  "sites",
  "files",
  "snippets",
  "links",
  "inbox",
];
for (const file of ["llms.txt", ...guides.map((name) => `llms/${name}.txt`)]) {
  const guide = await agentAsset(file);
  app.get(`/${file}`, (c) => c.text(guide, 200, { "Content-Type": "text/plain; charset=utf-8" }));
}

const skill = await agentAsset("SKILL.md");
app.get("/skills/shareit/SKILL.md", (c) => {
  c.header("Content-Disposition", 'attachment; filename="SKILL.md"');
  return c.text(skill);
});

const loginAttempts = rateLimit(10, 15 * 60_000);

app.get("/login", (c) => c.html(<Login />));
app.post("/login", async (c) => {
  const key = networkKey(trustedClient(c));
  // Count before verifying so parallel guesses can't slip past while Argon2 runs.
  if (!loginAttempts.take(key))
    return c.html(<Login error="Too many attempts. Try again in 15 minutes." />, 429);
  const form = await c.req.parseBody();
  const password = typeof form.password === "string" ? form.password : "";
  if (!(await verifyPassword(password))) return c.html(<Login error="Invalid password" />, 401);
  loginAttempts.reset(key);
  await createSession(c);
  return c.redirect("/admin");
});
app.post("/logout", async (c) => {
  await destroySession(c);
  return c.redirect("/");
});

app.get("/admin/inbox-worker.js", serveStatic({ path: "./public/inbox-worker.js" }));
app.route("/admin", admin);
app.route("/admin", tagsAdmin);
app.route("/admin", shortlinksAdmin);
app.route("/admin", filesAdmin);
app.route("/admin", sitesAdmin);
app.route("/admin", snippetsAdmin);
app.route("/admin", inboxAdmin);
app.route("/admin", plansAdmin);
app.route("/admin", pollsAdmin);
app.route("/admin", albumsAdmin);
app.route("/admin", visitorsAdmin);

app.use("/api/*", requireShareKey);
app.use("/api/*", validateUploadTags);
app.route("/api", searchApi);
app.route("/api", tagsApi);
app.route("/api", planApi);
app.route("/api", pollApi);
app.route("/api", albumApi);
app.route("/api", fileApi);
app.route("/api", siteApi);
app.route("/api", snippetApi);
app.route("/api", linkApi);

app.route("/", videoPublic);
app.route("/", filePublic);
app.route("/", sitePublic);
app.route("/", snippetPublic);
app.route("/", planPublic);
app.route("/", pollPublic);
app.route("/", albumPublic);
app.route("/", inboxPublic); // before shortlinkPublic — owns /inbox
app.route("/", shortlinkPublic); // last: catches /:slug

app.notFound((c) => c.text("Not found", 404));

const sweepSites = () =>
  cleanExpiredSites().catch((error) => console.error("Site cleanup failed", error));
void sweepSites();
setInterval(sweepSites, 60_000).unref();

if (process.env.NODE_ENV !== "test" && process.env.AUTO_TAGS !== "off") {
  setInterval(
    () => void runTagJob().catch(() => console.error("Tag queue unavailable")),
    3000,
  ).unref();
}

if (process.env.NODE_ENV !== "test") startVideoWorker();

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.SHAREIT_WORKTREE === "1" ? "127.0.0.1" : undefined;
console.log(`shareit listening on http://${hostname ?? "localhost"}:${port}`);

// Above the 20 s ping of dynamic plan event streams; Bun defaults to 10 s.
export default { port, hostname, fetch: app.fetch, idleTimeout: 60 };
