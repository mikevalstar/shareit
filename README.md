# shareit

Personal sharing system: short URLs, static sites, files, videos, code snippets, published HTML plans, polls, and photo albums, all with tracking.

Built with [Hono](https://hono.dev) + JSX SSR, SQLite via [Drizzle ORM](https://orm.drizzle.team), and [Bun](https://bun.sh).

## iPhone Home Screen

Open the dashboard in Safari over HTTPS, tap Share, choose **Add to Home Screen**, enable **Open as Web App**, and tap **Add**. The paper-plane icon opens the dashboard in its own window. Sign in again if prompted. ShareIt needs a network connection.

To get an alert when someone sends a file, open Settings in the installed app and enable Inbox notifications on that device. Tap an alert to go straight to the private inbox, even when ShareIt is already open on another page. In the installed app, open or save supported inbox files through the device share sheet without leaving the inbox. Alerts contain no filenames or notes. They stay enabled across sign-outs until you disable them on that device. ShareIt stores the Web Push keys and subscriptions in SQLite and sends alerts on a best-effort basis.

## Features

- **Short URLs** at `/<slug>` with visit tracking (IP, UA, referer).
- **Sites** at `/sites/<slug>/` — deploy a ZIP as one static site with page view tracking.
- **Files** at `/f/<slug>` — uploads on disk or private R2, downloads tracked.
- **Videos** at `/v/<slug>` — share the link after uploading. A processing page switches to
  Video.js when the MP4 is ready. Files and Videos share slugs, private descriptions and expiry.
  The first playback per page counts once. Preloading and seeking do not count as views.
- **Snippets** at `/s/<slug>` — multi-file, syntax-highlighted with Shiki. Visitors can wrap long lines and copy individual files. Link previews show the title and file count.
- **Inbox** at `/inbox` — a public file drop with private admin downloads, limited to 30 uploads an hour across all senders.
- **Plans** at `/p/<slug>.html` — HTML documents pushed by API and updated in place.
- **Polls** at `/poll/<slug>` — single- or multi-choice, Markdown/HTML options, results that update live.
  Voters name themselves once and are remembered by cookie, so they can change their vote
  until the poll closes (manually or at a scheduled time). Shared links unfurl in Slack with
  a generated preview image. The admin gets per-voter results, a CSV export, and a ranked
  results image for announcing the winner.
- **Albums** at `/a/<slug>` — drag a folder of photos onto the album page to upload them. Each
  photo gets a WebP thumbnail for the gallery and a 2560px JPEG for viewing. The original
  is kept untouched (EXIF included) for download. Photo pages show camera, lens, exposure, and
  GPS when present. Visitors can switch between original proportions and square crops.
  Photos start in capture order and the owner can drag to reorder them. Visitors can download one original
  or the whole album as a streamed zip.
- **Visitors** at `/admin/visitors` — a private map of where views came from, by city, region or
  country, with the latest visits listed below. Filter by the last 24 hours, 7, 30 or 90 days, or all time. Zoom in to separate nearby cities. Bots and your own network are left out until you include them.
- Single-user admin (argon2 password from env, cookie sessions, 10 sign-in attempts per IP every 15 minutes).
- Responsive Tailwind v4 interface with locally hosted DM Sans and Fraunces fonts.

## Video processing

Upload MP4, M4V, MOV or WebM files up to 10 GiB under **Videos**. Pause between 16 MiB
chunks or reselect the same file in the same browser to resume. The browser verifies saved
chunks before continuing. Use HTTPS or loopback for the browser digest API. Keep the original
on your device if you want an archival copy.

Install FFmpeg and FFprobe on the app host, with libx264, AAC, JPEG, scale with reset_sar,
and zscale or transfer-aware swscale for HLG/PQ tone mapping. Apply `bun run db:migrate`
before starting this release. Keep a single app process on the upload host and use persistent
local storage for `VIDEO_TEMP_DIR` (default `./data/video-tmp`). Keep that directory private
and outside the upload tree. Allow room for the input, output and a 20 GiB free-space reserve.
The app checks free space before accepting uploads and during processing.

The in-process worker reads `video_jobs` from SQLite or Turso. It encodes one video at a time,
tries VAAPI on `/dev/dri/renderD128` when available, and falls back to libx264. Set
`VIDEO_ENCODER=software` to skip VAAPI. Output is a fast-start H.264 MP4 targeting 2.5 Mbps,
at most 30 fps and 1280×720 (720×1280 portrait), with stereo AAC at 128 kbps when audio exists.
The player poster is a JPEG. After writing both files to R2 or disk, the worker checks their
SHA-256 digests, publishes them and removes the staged original. The direct `/f/` URL then
serves the converted MP4. Existing files and generic Files/API uploads keep their original bytes.

After a restart, unfinished jobs re-encode from the staged source. Use **Retry** on a failed
job within seven days. Cleanup runs on startup and every six hours, removing idle partial
uploads and old failures while preserving queued and active jobs. After cleanup, failed
videos require a new upload. Keep the staging volume across restarts and deployments.

## Setup

Use Bun 1.5 or later. Run `bun run typecheck` for types, `bun run check` for lint
and formatting checks, and `bun run fix` to apply lint fixes and format the source.

```bash
bun install

# Generate a password hash and put it in .env
cp .env.example .env
bun run hash-password 'your password here'
# paste the printed hash into ADMIN_PASSWORD_HASH in .env

# Initialize DB (applies drizzle/ migrations)
bun run db:migrate

# Dev (watches CSS + TS)
bun dev
```

Visit `http://localhost:3213`, log in, and start sharing.

### Visitor locations

Turn on **Add visitor location headers** in Cloudflare (Rules → Settings → Managed Transforms)
for the domain. Shareit stores the location Cloudflare sends with each view. It never looks up an
address itself, so without those headers views are counted but not mapped.

To locate views recorded before that, run this once on the server, after `bun run db:migrate`:

```bash
bun run backfill-locations
```

It downloads the current [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite) database,
fills in views that have an IP and no location, and keeps nothing on disk. Rerunning is safe.
Locations are approximate, and VPNs and mobile networks can be far off.

### T3 Code worktrees

Choose **New worktree** from a branch containing [t3.json](t3.json). T3 runs
`bun run worktree:setup` before starting the agent. For a manually created Git
worktree, run the same command from its root. Use **Dev** or `bun dev` to start
the app and **Test** or `bun test` to run the suite.

Setup installs locked dependencies, creates a private ignored `.env`, applies
migrations, seeds sample shares and builds CSS. If the main checkout's `.env` has
credentials for the `shareit-test` Turso database and R2 bucket, all worktrees share
them, so test data builds up in one place. Otherwise each worktree gets its own
`data/worktree.db` and `uploads`. Worktrees refuse any other remote database or bucket.

Use local storage for schema changes, because a migration on the shared database affects
every worktree. Delete the shared block at the end of the worktree's `.env` and rerun
setup. To move an older worktree to shared data, delete its `.env` and rerun setup.

The generated `PUBLIC_URL`
uses a free loopback port. In T3, open the running server from thread details, go to
Sign in and choose **Sign in to development environment**. For password testing,
use `WORKTREE_PASSWORD` from that worktree’s private `.env`.

Run `bun run dev:login /admin/albums` for a 15-minute preview link to an admin page.
Omit the path for the dashboard. The link starts a normal session, which persists
after the link expires. Keep the entire URL private. Anyone with access to the
local dev server can also use the quick-login button. Never expose it through a
proxy or tunnel. Only `bun dev` in a configured development worktree provides
these shortcuts. The `bun start` entry point has no preview or quick-login routes.

Admin, voter and plan cookies use the port as a suffix.
If the port is taken later, update both `PORT` and `PUBLIC_URL` before restarting.
Background tagging and link screenshots start disabled.

`bun run db:seed` applies pending migrations and inserts the samples once. Repeating
setup preserves edits and deletions. For a fresh dataset, switch the worktree to local storage.
The samples include linked pages, downloads, inbox messages, a multi-file snippet,
polls with votes, a photo album, tags and dashboard history. See [AGENTS.md](AGENTS.md)
for the Agent Browser login and verification workflow.

### Optional AI suggestions for short links and snippets

Paste a destination into the admin Links form. The original preview appears
first, then AI drafts fill in untouched fields. Undo either draft independently
or choose **Try again** for another version. Manual edits are preserved.
**Create link** saves immediately. The server finishes any pending preview and
AI draft in the background and updates only untouched fields. Manual edits and
explicitly restored originals take precedence. You can close the tab. Pending
jobs are in memory, so a server restart can interrupt them.

Use the pencil on any saved link to edit its title and description, regenerate
a draft or undo it. **Save changes** applies the text. The destination is
read-only. Screenshot capture saves independently, even if you cancel text edits.

Suggestions use the hostname,
path, available page preview metadata and text in the form. For YouTube videos, Shareit uses the video ID to request public title, channel,
duration and description from YouTube, falling back to oEmbed for basic details.
No API key is needed. The preview caches up to 128 videos for five minutes.
Suggestions use metadata only, without watching the video or reading captions.
Other links and failed YouTube previews use URLMeta with the full URL when
configured. Without metadata, a descriptive path or a short note helps.

On **New snippet**, paste code and choose **Suggest with AI** to send file
names, languages and up to 6,144 characters from the beginnings of up to 50
files to Ollama. The server limits the serialized excerpts to 7 KiB, leaving
room for instructions and the reply in an 8,192-token context. This is a
conservative estimate for the default model. Review the title, description
and available slug, undo individual suggestions or try again. Manual edits
are preserved. Wait for suggestions before creating the snippet to use them.
Saving with a blank slug generates a random URL as usual.

The server defaults to `OLLAMA_URL=http://127.0.0.1:11434` and
`OLLAMA_LINK_MODEL=qwen3.5:2b`. Run `ollama pull qwen3.5:2b` on the Ollama
host. For development with a remote host, forward the port over SSH
(`ssh -N -L 127.0.0.1:11434:127.0.0.1:11434 user@host`).
Manual link and snippet creation works without Ollama.

New raster images uploaded through Files or the files API are described in the background.
Shareit sends a metadata-free JPEG preview (up to 1024 px) to the configured Ollama server.
Set `OLLAMA_IMAGE_MODEL` to override `OLLAMA_LINK_MODEL` for images. Use a vision-capable model.
Use the pencil on any file to add or edit a private, searchable description (up to 500 characters).
Save an empty description to clear it. Generate and Regenerate are available for supported images.
If inference fails or the server restarts mid-job, use Generate to retry. Uploads remain available.

### Link thumbnails

Shareit saves a private WebP copy of supplied preview images and YouTube thumbnails.
The remote image remains a fallback while the copy is pending or unavailable.
Without an image, creating a link queues a screenshot. This visits the destination
and may consume a single-use URL. Dashboard reads can populate missing image copies
but never trigger a visit to the destination to take a screenshot. Set
`LINK_SCREENSHOTS=off` to disable both background fetches and manual capture.
Use the capture button in the Edit link dialog to explicitly refresh a screenshot.
A saved screenshot takes precedence over a supplied image.

Install Google Chrome on the server with its sandbox enabled. Playwright renders
public HTTP(S) HTML using static images, styles and fonts. JavaScript, credentials,
nonstandard ports and private addresses are excluded. Sites requiring scripts
or login may have incomplete previews. The queue is in memory and processes one
page at a time. Retry interrupted captures manually. Admin-only WebP files live
under `UPLOAD_DIR/link-thumbnails`.

### Admin thumbnails

The dashboard and admin lists share one private 384×216 WebP per item revision.
R2 deployments queue previews after changes. Existing items and interrupted jobs
are filled on first access. Concurrent requests share the same render. Authenticated
requests redirect to a five-minute signed R2 URL. Disk deployments generate on
first use and serve the saved file through Shareit. Both store previews under
`UPLOAD_DIR/thumbnails` and replace superseded versions.

A plan uses its R2 ETag, a site its deployment ID, and an album its first three
ordered photos. File and inbox previews use the immutable upload and card label.
Snippet and poll cards track their visible content, including vote percentages.
An unchanged preview survives server restarts. Sites and plans use
sandboxed Google Chrome with JavaScript and network access disabled. Pages that
depend on scripts or external assets may appear incomplete. Password-protected
plans show a lock. Previewing an Inbox item leaves it unread.

For first-page PDF previews, install `pdftoppm` (Poppler) and `prlimit` (util-linux).
Without these tools, PDFs get a file type and size card like other unsupported files.

## Routes

| Path                     | Purpose                          |
| ------------------------ | -------------------------------- |
| `/`                      | Landing with inbox and sign-in links |
| `/login`                 | Admin login                      |
| `/admin`                 | Dashboard with view counts       |
| `/admin/links`           | Manage short links + create inline |
| `/admin/sites`           | Deploy, republish, search and delete sites |
| `/sites/:slug/*`          | Public static site and assets |
| `/admin/videos`          | Upload videos and copy player links |
| `/admin/files`           | Manage files + drag-drop upload  |
| `/admin/inbox`           | Review, download, and delete inbox files |
| `/admin/plans`           | Manage HTML plans and plan passwords |
| `/admin/settings`        | Manage inbox notifications, the share key and Ollama |
| `/admin/new/snippet`     | Create snippet (multi-file)      |
| `/admin/polls`           | Manage polls, open/close voting  |
| `/admin/polls/:id/results` | Per-voter results + CSV export |
| `/admin/polls/:id/results.png` | Ranked results image to share the winner |
| `/admin/albums`          | Manage albums                    |
| `/admin/albums/:id`      | Album details, photo upload, drag reorder |
| `/inbox`                 | Public inbox file drop           |
| `/:slug`                 | Public short URL redirect        |
| `/v/:slug`               | Public video player              |
| `/f/:slug`               | Public file download             |
| `/s/:slug`               | Public snippet view              |
| `/s/:slug/og.png`        | Generated snippet preview image  |
| `/p/:slug.html`          | Public HTML plan                 |
| `/poll/:slug`            | Public poll (view + vote)        |
| `/poll/:slug/og.png`     | Generated link-preview image     |
| `/poll/:slug/tally.json` | Live counts the poll page polls (untracked) |
| `/a/:slug`               | Public album grid                |
| `/a/:slug/:photoId`      | Public photo page with camera details |
| `/a/:slug/:photoId/original` | Original download (tracked)  |
| `/a/:slug/download.zip`  | Whole album as a streamed zip    |
| `/llms.txt`              | Agent guide index and authentication |
| `/llms/<topic>.txt` | Task guides for search, each share type and Inbox |

## Share API

Open `/admin/settings` using the gear beside Sign out to copy the randomly generated share key. Send it in the
`X-Share-Key` header; the same key covers plans, polls, albums, sites, files, snippets, and short
links. `/llms.txt` documents the API for AI agents — export the key as `SHAREIT_KEY` where
the agent runs and point it at that URL, and it can share on your behalf.

Admin Settings offers copyable installation commands for Codex, Claude Code, Grok Build, Antigravity and GitHub Copilot and a public download at
`/skills/shareit/SKILL.md`. The skill reads the live guide and contains no credentials.
Fetch guides without credentials using `curl -fsS`. Python clients should identify themselves
with a descriptive `User-Agent` such as `ShareItGuideReader/1.0`. Cloudflare can reject the
default urllib client with [error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/).

### Search

The dashboard, individual share lists and authenticated `GET /api/search` share the same
[metadata search](src/lib/search.ts). SQLite uses an FTS5 trigram index. Turso scans the same metadata for literal substrings. Run `bun run db:migrate` to index existing shares and install
the triggers that keep metadata and active tags in sync. No background service is needed.

Search for `mountain sunset` to require both substrings in any order, even across fields.
Use quotes for a phrase, or paste a public share URL, including one with a query string or fragment.
Exact titles and slugs rank first, then prefixes, then the full phrase anywhere in a title or slug.
Other matches favor titles and slugs over tags, descriptions and other metadata. Newer items win ties.
Metadata includes filenames, link targets and page titles, file MIME types and snippet languages.
Plan HTML, dynamic documents, code, file contents, individual photos and Inbox stay out of the index.

Use the filter button or type `type:image tag:travel after:2026-06-01 before:2026-07-01`.
Dates use UTC, including the start date and excluding the end date. Plans use the last HTML
update, other shares use creation time. Images and videos are subsets of Files in search. Use `type:video` for videos.
Video results include `playerUrl` alongside the direct file URL.

Agents can send `q`, `type`, `tag`, `after`, `before` and `page` with the usual `X-Share-Key`.
The response includes `page`, `pageSize`, `total` and `results` with type, slug, title, public URL,
tags, date and expiry status. Private descriptions are searchable but omitted from responses.
See the [search guide](src/assets/llms/search.txt) for examples.

### Private tags

The [starter migration](drizzle/0013_starter_tags.sql) adds 100 topics once, without replacing
custom tags. Ollama uses the groups of explicitly assigned tags for context and only assigns existing tag names.
When nothing matches, it leaves the item without automatic tags. Admins and uploading agents
can still create new tags. Deleting a starter tag removes it until explicitly recreated.

Admin → Tags manages one vocabulary across all share types and Inbox. Select a tag to rename,
merge or delete it everywhere. Star tags for quick access in the picker. Drag tags between
groups or use Select to move several at once. Edit a group to change its color, name,
Lucide icon or position. Tags inherit their group icon unless you choose a custom one.
Choose Use group icon to reset a tag. Uncategorized tags default to the tag symbol.
Deleting a group moves its tags to Uncategorized and keeps favorites intact.
The group item count opens a list of distinct matching items. Select a tag and choose
View tagged items to narrow the list. Group names and favorites stay out of the Share API.

Use the tag
button on a share, Inbox item or album photo to add or remove tags. Removing a tag suppresses
that suggestion on future automatic runs.

For new API uploads include `X-Share-Tags: ["topic","project"]`. New names are created automatically.
See [the tags guide](src/assets/llms/tags.txt) for listing and adding tags to existing shares.

Run `bun run db:migrate` to migrate existing plan tags and install SQLite triggers for queueing
and cleanup. Schema push alone does not install triggers. New uploads queue background work
for Ollama. Album photos use the vision model (`OLLAMA_IMAGE_MODEL`, falling back to
`OLLAMA_LINK_MODEL`) with a metadata-free JPEG preview up to 384 px, the filename and
album title, plus up to 2 KiB of existing tag names. Image requests allow five minutes
for CPU inference. Other shares use the text model with bounded metadata such as titles,
filenames, descriptions and link hostname/path. Tagging never sends originals, EXIF or votes.
Inbox and protected plans are excluded from automatic jobs. Set `AUTO_TAGS=off` to pause the
worker. Pending jobs survive restarts. Use Admin → Settings → Auto-tagging to retry failures or queue untagged items.
Agent and manual assignments are preserved during automatic regeneration.

### Plans

The share key grants access to **all plans**, including password-protected originals.
`GET /api/plans` returns paginated metadata. Filter with `q` (title or slug), `tag`, `from`
and `to` (inclusive UTC dates of the last HTML update), and `page` (starting at 1).
GET the returned `updateUrl` to download the original HTML. JSON POST and PATCH accept
private `tags` arrays. PATCH replaces the set, while PUT preserves it.

The request body is the raw HTML document.

Create a plan:

```bash
curl --fail-with-body \
  -X POST \
  -H "X-Share-Key: $SHAREIT_KEY" \
  -H "Content-Type: text/html; charset=utf-8" \
  --data-binary @plan.html \
  https://share.valstar.dev/api/plans
```

The API returns HTTP `201` with JSON containing `slug`, `url`, and `updateUrl`:

```json
{
  "slug": "Ab3def4Gh5jk",
  "url": "https://share.valstar.dev/p/Ab3def4Gh5jk.html",
  "updateUrl": "https://share.valstar.dev/api/plans/Ab3def4Gh5jk.html"
}
```

Overwrite that plan by sending the replacement HTML to `updateUrl`:

```bash
curl --fail-with-body \
  -X PUT \
  -H "X-Share-Key: $SHAREIT_KEY" \
  -H "Content-Type: text/html; charset=utf-8" \
  --data-binary @plan.html \
  https://share.valstar.dev/api/plans/Ab3def4Gh5jk.html
```

Updates return HTTP `200`. API errors are JSON with an `error` field. The default
maximum document size is 5 MiB and can be changed in bytes with `PLAN_MAX_BYTES`.

In **Admin → Plans**, choose **Add password** or **Protected** to set, generate, change,
or remove a password. Copy it before saving. Only the Argon2id hash is stored. Visitors
unlock one plan for 12 hours. Changing the password revokes previous unlocks. Replacing
the HTML preserves the password. Existing plans stay public until protected.

Agents can POST JSON such as `{"html":"<h1>Draft</h1>","generatePassword":true}` to
`/api/plans` for protection from the first request. PATCH the returned `updateUrl` with
`{"password":"your new password"}`, `{"generatePassword":true}`, or `{"password":null}`
to set, regenerate, or remove protection. POST and PATCH return `passwordProtected`.
Generated passwords appear once in `generatedPassword`. See [the agent guide](src/assets/llms/plans.txt).

**Dynamic plans** run Claude artifacts that store data with `claude.use("db")`. Turn one on with
**Dynamic** in Admin → Plans, `"dynamic": true` in the POST JSON, or PATCH `{"dynamic": true}`.
The server then injects a small runtime that keeps the page's documents in SQLite, shared live
by every visitor; anyone who can open the plan can change its data. **Data** in Admin → Plans
shows the raw documents and can wipe them even when dynamic mode is off. Each plan can hold
1,000 documents and 5 MiB total including paths, with 100 KiB of JSON per document.

**Bundle dynamic pages into a single HTML file.** Inline scripts and styles, embed assets as
data URLs and precompile JSX. External scripts, assets, frames, dynamic code evaluation and
connections outside the plan’s own data API are blocked. Static plans keep their existing policy.
Turning off dynamic mode removes the injected runtime. Check for it before using shared data.
A data endpoint 401 can also mean the plan is missing or static. Check the plan listing before
replacing a share key.

Every dynamic page receives a bearer token scoped to that plan. Anyone with a public link
can open the page and get a token. Use a password for private data. Tokens expire after at
most 12 hours, bounded by the password unlock. A password change or runtime toggle revokes
existing tokens and closes live subscriptions. Reload to reconnect. Trusted agents can use
the global `X-Share-Key` directly for all plans, including protected ones. Never embed it in HTML.

Plan and sign-in limits use the socket address. Behind a reverse proxy, set `PLAN_TRUSTED_PROXY`
to the exact peer IP (a proxy dialing `localhost` may connect from `::1`) only if that proxy overwrites `X-Real-IP`. For a Cloudflare Tunnel
that overwrites `CF-Connecting-IP`, also set `PLAN_PROXY_HEADER=cf-connecting-ip`.
Otherwise visitors behind the proxy share one client budget, and a stranger can lock you out of signing in. Stream state, rate limits and
leases live in memory and assume a single Bun process.

Run `bun test` for the full suite or `bun test src/plan-isolation.test.ts` to check three plans
over loopback with a temporary database and uploads directory.

### Polls

JSON in, JSON out. Option and description content is Markdown or HTML.

| Method  | Path               | Purpose                                                    |
| ------- | ------------------ | ---------------------------------------------------------- |
| `POST`  | `/api/polls`       | Create: `title`, `options[]`, optional `description`, `slug`, `multi`, `closesAt` |
| `GET`   | `/api/polls/:slug` | Poll, options with ids + counts, and each voter's picks    |
| `PATCH` | `/api/polls/:slug` | Change any field; `closesAt` set to now closes, `null` reopens |

`PATCH` with `options` replaces the list. Pass `{ "id", "content" }` for options to
keep with their votes and plain strings for new ones. Omitted options lose their votes.
Unknown or repeated IDs return 400 and leave the poll unchanged. Full examples are in
[`src/assets/llms/polls.txt`](src/assets/llms/polls.txt).

### Albums

| Method   | Path                              | Purpose                                         |
| -------- | --------------------------------- | ----------------------------------------------- |
| `POST`   | `/api/albums`                     | Create: `title`, optional `description`, `slug`, `expiresAt` |
| `GET`    | `/api/albums/:slug`               | Album with its photos in display order          |
| `PATCH`  | `/api/albums/:slug`               | Change fields; `order` (photo ids) sets a manual order, `null` resets to capture order |
| `POST`   | `/api/albums/:slug/photos`        | Upload one photo as multipart field `file`      |
| `DELETE` | `/api/albums/:slug/photos/:id`    | Remove a photo and its files                    |

One photo per request; behind Cloudflare each request must stay under 100 MB.
Accepted formats: JPEG, PNG, WebP, AVIF, TIFF (no RAW).
Expiry blocks new public requests to Shareit immediately. With disk storage, thumbnails
and display images can stay cached for up to seven days, capped at scheduled expiry.
With R2, follow the temporary redirects described below.

### Sites

Drop a ZIP on `/admin/sites` or upload it with the share key. From a project with a built
`dist/` directory, run the following with `PUBLIC_URL` and `SHAREIT_KEY` set.

```bash
(
  set -e
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  (cd dist && zip -qr "$tmp/site.zip" .)
  curl --fail-with-body -H "X-Share-Key: $SHAREIT_KEY" -F "file=@$tmp/site.zip" "$PUBLIC_URL/api/sites"
)
```

Use the returned `url`. Include `index.html` at the root or in a single wrapper folder. Build
with relative asset paths. Directory URLs load their own index, and unknown paths return 404.
Scripts run in a sandbox without origin storage, cookies, form submission or service workers.
Only HTML page loads count toward views. ZIPs use `FILE_MAX_BYTES` (default 100 MiB), with
10,000 entries and 500 MiB expanded allowed. Hidden paths and Mac metadata are skipped.

| Method | Path | Action |
|---|---|---|
| POST | `/api/sites` | Multipart ZIP `file`, optional `slug` and future ISO `expiresAt` |
| PUT | `/api/sites/:slug` | Republish with a complete replacement ZIP in multipart field `file` |
| GET | `/api/sites` or `/api/sites/:slug` | List or inspect deployments |
| PATCH | `/api/sites/:slug` | Set `expiresAt`, or clear it with `null` before expiry |
| DELETE | `/api/sites/:slug` | Permanently remove this deployment |

POST creates a new share and returns 409 for an existing slug. To update a site, choose
**Republish** on its row or PUT a fresh ZIP to its API URL. The server validates and extracts
the build under `UPLOAD_DIR/sites/` before switching the live folder and removing the old one.
Any omitted files disappear. The URL, view history, creation date and expiry stay the same.
Invalid ZIPs leave the live build untouched.
The app serves all sites directly. No extra web server or per-site configuration is needed.
Expiry immediately blocks access. A startup and once-per-minute cleanup removes expired
folders and database rows. Deletion and setting a past expiry remove them immediately.

### Files, snippets, and short links

| Method  | Path                  | Purpose                                                        |
| ------- | --------------------- | -------------------------------------------------------------- |
| `POST`  | `/api/files`          | Upload one file as multipart field `file`, optional `slug`, `expiresAt` |
| `PATCH` | `/api/files/:slug`    | Change `slug`, download `filename`, or `expiresAt`             |
| `POST`  | `/api/snippets`       | Create: `files[]` (`filename`, `language`, `content`), optional `title`, `description`, `slug`, `expiresAt` |
| `PATCH` | `/api/snippets/:slug` | Change any field; `files` replaces the list                    |
| `POST`  | `/api/links`          | Create: `target` (http/https), optional `slug`, `title`, `expiresAt` |
| `PATCH` | `/api/links/:slug`    | Change any field, including `target`                           |

Each also has `GET /api/<kind>` (list) and `GET /api/<kind>/:slug` (read). Responses carry the
public `url` and an `expired` flag; expired shares 404 publicly but stay readable by the API.
Uploads default to a 100 MiB limit, set in bytes with `FILE_MAX_BYTES`. Short-link slugs can't
shadow app routes (`admin`, `api`, `login`, `logout`, `inbox`, `static`). Public file downloads
are sandboxed, so an uploaded HTML or SVG file can't run script on the site's origin. Examples are
in [the task guides](src/assets/llms/); [`src/share-api.test.ts`](src/share-api.test.ts)
covers the contract.

## Production

```bash
bun run build       # bundles Tailwind to public/app.css
bun run start       # runs the server
```

### Direct downloads from R2

Keep sharing the Shareit URL. With R2 enabled, album thumbnails, display images,
originals, common raster images in Files and other Files uploads of at least 1 MiB
use a 307 redirect to a private object. Shareit checks access and tracks downloads
before redirecting. The signed URL works for up to five minutes, capped at any
scheduled expiry. Anyone with it can reuse it during that window, even after a
manual expiry. Such requests bypass both Shareit tracking and the share domain's
CDN cache. Do not log or share these URLs.

HTML, XML and SVG stay behind the Shareit sandbox. Large files without a recognized
inline format download as attachments. Small non-image files, album ZIPs, inbox
downloads, plans and sites still stream through Shareit. Uploads are unchanged.

### Copy uploads to a private R2 bucket

Keep `STORAGE_BACKEND=disk` during setup. Configure `R2_BUCKET`, `R2_ENDPOINT`,
`R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` with a separate object read/write key
for each bucket. The app still checks permissions and expiry and tracks downloads.
Worktrees use `shareit-test` when it is configured. Automated tests use disk.

1. Back up uploads and the inbox. Pause writes and run the following from the app
   directory with the same upload and inbox paths as the server. Save the manifest
   outside both directories in a private location.
   ```bash
   umask 077
   STORAGE_BACKEND=r2 bun run storage:migrate shareit-test > "$HOME/shareit-storage-manifest.jsonl"
   ```
2. Check the verified count and byte total. Each line maps a source path to a key
   and SHA-256 digest. The copy skips identical objects and fails on mismatches.
   It does not remove extra objects or modify local files. Resolve any conflicts
   before switching. Files under the inbox use the `inbox/` prefix, even when the
   inbox is inside uploads. Other files use `uploads/`. Keep both path settings.
3. Set `STORAGE_BACKEND=r2`, restart and check existing shares and new uploads.
   To revert before new writes, switch back to disk. Reconcile any subsequent
   uploads, changes and deletions before reverting a writable deployment.

### Switch to Turso Database (Rust)

Worktrees share a `shareit-test` database when it is configured. Automated tests use
local SQLite. The [database connection](src/db/index.ts)
uses the libSQL client protocol to talk to the Rust engine when both
`TURSO_DB_URL` and `TURSO_DB_TOKEN` are configured. Keep these in the deployment
environment. Uploads and their paths stay on the same host.

1. Rehearse with a disposable seeded database first. Use the [Turso CLI](https://docs.turso.tech/quickstart)
   and check that `turso db import --help` lists `--tursodb`. Sign in with `turso auth login`.
2. For the actual switch, pause writes, back up SQLite and uploads, and apply pending local migrations.
   Run `bun run db:transfer /path/to/source.db /private/shareit-new.db`. The
   [snapshot tool](src/scripts/transfer.ts) removes unsupported FTS5 objects from the copy.
   Treat the file as a secret. It includes access keys, visitor data and sessions.
3. Run `turso db import --tursodb /private/shareit-new.db`. This creates a new database
   named after the file. Check the engine and URL with `turso db show shareit-new`.
   Store a token from `turso db tokens create shareit-new` securely alongside the URL.
4. Run `bun run db:migrate` against that target. Compare table counts, test sign-in, old links,
   search, tag edits, votes and dynamic plan updates before reopening traffic.
   To roll back before reopening, remove both Turso variables and restart with the original
   SQLite file. After reopening, reconcile newer writes before switching back.

Persistent state by default lives in `./data` (SQLite) and `./uploads` (files, sites and album photos). Back up both.
Inbox storage defaults to `./uploads/inbox`; override it with `INBOX_DIR`. The maximum
accepted inbox upload defaults to 50 MiB and can be set in bytes with `INBOX_MAX_BYTES`.
Plan HTML is stored in a `plans` directory inside the inbox storage directory.
Run `bun run db:migrate` after pulling schema changes.

## Notes

- Poll voter identity is a cookie (`shareit_voter`) refreshed on every visit; browsers cap
  cookie lifetime at 400 days. Different browsers/devices (e.g. Slack's in-app browser vs.
  desktop) are different voters — the name field is what makes duplicates visible.

- Share lists show the last seven days of activity using server-rendered bars. The dashboard shows 30 days with the latest seven highlighted.
