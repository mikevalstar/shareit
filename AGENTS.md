# Shareit agent guide

## Worktrees and browser verification

T3 runs `bun run worktree:setup` before the first turn in a new linked worktree.
Run it manually if setup was skipped. Reruns preserve credentials and existing seed edits.
Worktrees share one test dataset, the `shareit-test` Turso database and R2 bucket. Setup
takes only those credentials from the main checkout. Never copy its `.env` or use real data.
Leave the test data you create when you finish, so it builds up over time, and don't edit
or delete records you didn't create.
**Before changing the schema**, delete the shared block at the end of the worktree's `.env` and rerun
setup. This switches to local SQLite and disk, so an unmerged migration can't break other worktrees.
Run `bun test`, `bun run typecheck` and `bun run check` before handing off code changes.

**Use Agent Browser (`agent-browser`) to verify user-facing changes** in the running
app. Start `bun dev` in the worktree if needed. In another terminal in that same
directory, use a dedicated session and the generated local URL.

```bash
url=$(sed -n 's/^PUBLIC_URL=//p' .env)
export AGENT_BROWSER_SESSION="shareit-${url##*:}"
agent-browser open "$url/login"
agent-browser snapshot -i
agent-browser click 'form[action="/dev/login"] button'
agent-browser wait --url '**/admin'
agent-browser snapshot -i
```

Exercise the changed workflow end to end. Check the resulting state after reload,
inspect browser errors, and check desktop and mobile widths for layout changes.
Use `agent-browser set viewport 390 844` for mobile. Refresh snapshots after navigation.
Try the seeded album at `/a/outdoors`, open poll at `/poll/trail`, closed poll at
`/poll/lunch`, snippet at `/s/distance` or plan at `/p/weekend23456.html`.
Keep credentials out of logs and screenshots. Close your session with `agent-browser close`
and stop temporary test servers. Report what you tested and any gaps.

For UI review in a local development worktree, leave its loopback `bun dev` server
running and include a clickable **Preview changes** link in the final T3 reply.
Run `bun run dev:login /admin/albums` immediately before replying, substituting the
relevant local admin path. Use the whole URL including the fragment. It expires in
15 minutes. Only share it in the local review conversation. Never put it in a commit,
PR, issue, screenshot, deployed page or external message. If the app is running via
`bun start`, use the normal login. Never enable development access for production.

## Commands

```bash
bun install              # install deps

bun dev                  # concurrent: tailwind CSS watch + hot-reload server
bun start                # run server only (assumes CSS already built)
bun run build            # build minified Tailwind CSS to public/app.css

bun run db:push          # apply schema directly to SQLite (dev; drizzle-kit via @libsql/client)
bun run db:generate      # generate migration SQL from schema diff
bun run db:migrate       # apply local or Turso migrations (src/scripts/migrate.ts)
bun run db:transfer <source.db> <new.db>  # prepare an offline copy for turso db import --tursodb

bun run backfill-locations   # one-off: locate old events from their IPs (downloads DB-IP City Lite)

bun run hash-password '<pw>'   # prints a paste-ready ADMIN_PASSWORD_HASH line

bun test                 # API tests against a throwaway DB + upload dir
bun run typecheck        # built-in Bun type checker
bun run check            # read-only lint and format checks
bun run fix              # apply lint fixes and format
bun run lint             # Bun lint only
bun run format           # Bun fmt
```

Use Bun 1.5+. The check and lint scripts shadow Bun commands, so use `--no-script` to
invoke those built-ins directly. Keep Tailwind CSS and generated assets out of formatting.

## Environment

`.env` quirks specific to Bun (we hit both of these):

- **`$` in values must be backslash-escaped as `\$`.** Bun's `.env` parser expands `$VAR` refs even inside single or double quotes. The argon2 hash contains many `$`s; the only way to preserve it is `\$argon2id\$v=19\$...`. The `hash-password` script outputs a paste-ready, pre-escaped line.
- Bun auto-loads `.env` from the cwd. Do not use `dotenv`.

Required env vars: `ADMIN_PASSWORD_HASH`, `PUBLIC_URL` (used to render full URLs in the dashboard/snippet view), `PORT`, `DB_PATH`, `UPLOAD_DIR`.

## Architecture

shareit is a single-user personal sharing app with resource types — short links, sites, files, code snippets, plans, polls, and photo albums — each tracked via a shared event log. Server-side rendered with Hono's JSX renderer; Drizzle with `@libsql/client` for local SQLite or hosted Turso Database (Rust). Worktrees share the `shareit-test` database. Automated tests stay local. See the [transfer instructions](README.md#switch-to-turso-database-rust) for remote setup.

### Layout

```
src/
  index.tsx           Hono app entry: mounts routes, handles /, /login, /logout
  db/
    schema.ts         Drizzle schema (shortlinks, sites, files, snippets, plans, polls, voters, events, sessions, …)
    index.ts          async Drizzle client for SQLite or Turso
  lib/
    auth.ts           argon2 verify, session create/destroy, requireAuth middleware
    track.ts          inserts a row into `events` for every public hit
    visitors.ts       filters and groups events by place for the visitor map
    ids.ts            nanoid generators (newId, newSlug)
    config.ts         siteUrl + fullUrl helpers (read PUBLIC_URL)
    markdown.ts       marked + sanitize-html (agents author polls and albums, so no scripts reach the page)
    rate-limit.ts     in-memory attempt limits for sign-in and the inbox
    voter.ts          long-lived poll voter cookie
    polls.ts          poll reads/writes shared by the admin form and the API
    photos.ts         photo ingest (sharp resize + exifr EXIF), album/photo reads, storage paths
    share-key.ts      X-Share-Key (stored in settings) guarding /api/*
    api-fields.ts     zod fields + slug helpers shared by the file/snippet/link APIs
    og-image.ts       satori + resvg PNGs: poll link preview + ranked results image
    plan-data.ts      dynamic plan document store (paths, queries, limits, change notification)
  routes/
    admin.tsx         /admin dashboard (lists + view counts)
    shortlinks.tsx    /admin/links, /api/links, public /:slug redirect
    sites.tsx         /admin/sites, /api/sites, public /sites/:slug/* (ZIP deploys, permanent expiry)
    files.tsx         /admin/files, /api/files, public /f/:slug download
    snippets.tsx      /admin/new/snippet, /api/snippets, public /s/:slug view
    plans.tsx         /admin/plans (+ data view), /api/plans, public /p/:slug.html and /p/:slug/api
    polls.tsx         /admin/polls (+ results, CSV), /api/polls, public /poll/:slug view/vote/og.png
    albums.tsx        /admin/albums (upload, reorder), /api/albums, public /a/:slug grid, photo, zip
    visitors.tsx      /admin/visitors map of where views came from
  components/         One component per file (shadcn-style, flat). Primitives:
                      button, link-button, icon-button, card, label, help, input,
                      textarea, input-group, pill, kbd, brand-mark, sr-only, cls.
                      Composites: page-hero, kind-badge, share-list, form-page,
                      sparkline, icons, clipboard-script, pagination.
  views/
    layout.tsx        Global <html>, nav, scroll-shadow script
    pages/            One file per page; index.ts re-exports
  assets/
    fonts/            DM Sans / DM Serif Display .woff for satori (it can't read woff2)
    llms.txt          agent API guide served at /llms.txt
    plan-runtime.js   browser claude.use("db") shim inlined into dynamic plans
  scripts/
    hash-password.ts  CLI: argon2id hash with $ pre-escaped for .env
    migrate.ts        applies migrations, skipping SQLite FTS5 on Turso
    backfill-locations.ts  one-off: fills event locations recorded before the Cloudflare headers
```

### Imports

`tsconfig.json` defines a `@/*` → `src/*` path alias. Prefer `@/components/button`, `@/lib/format`, etc. over `../../...` chains. Bun resolves these natively at runtime (no bundler needed).

### Route mounting order matters

In `src/index.tsx`, `shortlinkPublic` is mounted **last** because it owns the catch-all `/:slug` route. If you mount it before `filePublic` or `snippetPublic`, it will swallow `/f/...` and `/s/...`. Anything new with its own URL prefix must be mounted before `shortlinkPublic`.

### Tracking

Every public-facing handler calls `track(c, kind, resourceId, action)` before responding. This writes to the `events` table (IP from `x-forwarded-for`/`x-real-ip`, UA, referer). View counts in the dashboard are computed with a `count(*)` per resource against this table — keep that in mind if scale matters; a denormalized counter would be the next step.

### Visitors

The owner should be able to see roughly where a share is being opened, and whether the person it was
sent to has looked at it. Bots and the owner's own visits would drown that out, so both are hidden by
default and one click away.

Location comes from Cloudflare's visitor location headers and is stored on the event at request time.
Nothing looks up an IP while serving, and no visitor IP goes to a third party. Events from before the
headers were filled once from DB-IP by [`backfill-locations.ts`](src/scripts/backfill-locations.ts);
its license requires the credit link on the page. Bots are recognised from the stored user agent on
read, so a better list also improves old data. "Your visits" means the network the admin is viewing
from now, not a stored identity.

Views often cluster around one metro area, so the map has to zoom far enough to separate neighbouring
cities, and it keeps its position while filters change. Cities and regions are circles because a
location is a point and only a guess. Countries light up as whole shapes. The page works without
JavaScript apart from zoom and hover details, which the lists repeat. Shapes come from
[`public/world.svg`](public/world.svg), with no map library, tiles or outside requests.

### Admin thumbnails

`src/lib/thumbnail-cache.ts` stores one WebP per item revision, with separate render queues
for HTML and media. Keep the revision tied to the visual inputs. Call `warmThumbnail` after
writes and `clearThumbnail` on deletion. Shortlinks have their own capture queue and
preserve explicit screenshots. Keep all access through authenticated admin routes and
never log signed URLs.

### Polls

A poll is `polls` + ordered `poll_options` (Markdown/HTML content, sanitized on render because the share
key must not be able to run script on the admin's origin). One `closes_at` column covers both
scheduled and manual close: closing now sets it to the current time, reopening clears it. Voters are
identified by the `shareit_voter` cookie (400-day max, refreshed on every view) pointing at a `voters`
row holding their name; a vote replaces that voter's `poll_votes` rows for the poll. Public pages set
Open Graph / Twitter tags through the `og` prop on `Layout`, so Slack unfurls them with the generated
`/poll/:slug/og.png`.

### Dynamic plans

Dynamic plans support self-contained HTML artifacts using `claude.use("db")`. Marking a
plan dynamic (admin toggle, or `dynamic: true` on the API) makes the server inline
[`src/assets/plan-runtime.js`](src/assets/plan-runtime.js) at the top of the HTML. It defines
`window.claude.use`: `"db"` resolves a close copy of Claude's document store, and every other
capability resolves `null`, which artifact code already handles.

The data lives in `plan_docs`, one JSON document per path, kept across republishes and deleted with
the plan. [`src/lib/plan-data.ts`](src/lib/plan-data.ts) owns the store: path grammar, queries,
limits (100 KiB per document, 5 MiB including paths, 1,000 docs, per-client and per-plan read/write budgets) and change notification. The
page talks to `POST /p/<slug>/api` (one RPC endpoint) and listens on `GET /p/<slug>/api/events`
(server-sent events naming each changed path; subscriptions refetch). Deliberately not copied:
access rules, per-viewer identity, offline cache. Anyone who can open the plan can write, and
`claude.use("user")` resolves `null`.

Dynamic plans run with an opaque sandbox origin, bundled assets and a CSP allowing fetch only
to their own RPC and SSE endpoints. CORS allows the sandbox origin `null`. The runtime uses
`Authorization: Bearer` on both requests and streams. The server rotates the per-plan signing
secret and closes streams on password or dynamic mode changes. Agents retain global `X-Share-Key`
access. Data calls do not affect view counts. The admin can page through documents or wipe
them at `/admin/plans/:id/data` even after disabling the runtime.

Run `bun test src/plan-isolation.test.ts` for a multi-plan HTTP test with an isolated database.

### Albums

A photo share is always an album (`albums` + `photos`); sharing one photo means linking to its page
inside an album, `/a/:slug/:photoId`. Each upload is one photo per request — the admin drop zone sends
files a few at a time, which keeps every request under Cloudflare Tunnel's 100 MB body cap in prod.
[`src/lib/photos.ts`](src/lib/photos.ts) keeps the original byte-for-byte (EXIF and GPS included, on
purpose — the photo page shows the camera details) and writes a 2560px JPEG for viewing and a WebP
thumbnail for the grid, all under `UPLOAD_DIR/albums/<albumId>/<photoId>/`. Order is capture time
until the owner drags photos around: `position` is null until a manual reorder, and nulls sort last
by capture time, so later uploads append in capture order. The grid is justified rows done in CSS
(flex-grow by aspect ratio), no JS. "Download all" streams a zip built on the fly with `client-zip`.

On disk, derived images have public cache headers. With R2, live album images and originals
redirect to short-lived presigned URLs. Only requests to Shareit for the original count as downloads.
Keep redirects private and uncached. Expired owner previews and album ZIPs stay proxied. Album page
views are tracked as kind `album`, photo page views and original downloads as kind `photo`.

### Share API and llms.txt

`/api/plans`, `/api/polls`, `/api/albums`, `/api/sites`, `/api/files`, `/api/snippets`, and `/api/links` are for scripts and AI agents, authenticated by the single `X-Share-Key`
shown on `/admin/settings`. [`src/assets/llms.txt`](src/assets/llms.txt) is the agent-facing guide, served at
`/llms.txt` with `{{SITE_URL}}` replaced by `PUBLIC_URL`. When the API changes, update it alongside the
README — it's the contract agents read.
Fields shared by the file, snippet, and link APIs (slug, `expiresAt`, http(s) URLs) live in
[`src/lib/api-fields.ts`](src/lib/api-fields.ts). [`src/share-api.test.ts`](src/share-api.test.ts)
runs the real app against a temp database and upload dir; keep it passing when the API changes.

### Auth

Single-user. Password lives in `ADMIN_PASSWORD_HASH` (argon2id). On login, a session row is inserted into the `sessions` table and an HTTP-only cookie `shareit_sid` is set. Sign-in attempts are limited per IP, which behind a proxy depends on `PLAN_TRUSTED_PROXY`. `requireAuth` is a Hono middleware applied to every `/admin/*` router via `.use("*", requireAuth)`. There is no user table — there's only one admin.

### Styling

Tailwind v4 only — `src/styles/app.css` contains nothing but `@import`, `@source`, `@view-transition`, and the `@theme {}` token block (warm light bg, blue primary, DM Sans / DM Serif Display / DM Mono). No `.btn`/`.card`/etc. component classes — reusable visual primitives live as one-component-per-file JSX modules under `src/components/` (`Button`, `LinkButton`, `IconButton`, `Card`, `Input`, `Textarea`, `Label`, `InputGroup`, `Pill`, `Kbd`, `BrandMark`, etc.). Each composes a Tailwind utility string; the same strings are also exported from `@/components/cls` as the `cls` object for places that need raw class names (e.g. injected HTML in `<script>` blocks). Prefer these components when adding new UI to keep the look consistent. Theme colors are referenced via Tailwind v4 arbitrary-variable syntax (`bg-(--color-primary)`, `text-(--color-text-muted)`). The `copy-btn` class still appearing on action buttons is a clipboard.js JS hook, not styling.

The Tailwind CLI watches `src/styles/app.css` → emits `public/app.css`, which the layout serves at `/static/app.css` via Hono's `serveStatic`.

### Drizzle

`drizzle.config.ts` points at `./data/shareit.db` (overridable by `DB_PATH`). The schema uses a tiny `ts()` helper for `created_at INTEGER NOT NULL DEFAULT (unixepoch())` columns. Use `db:push` during development; only generate migrations once the schema is stable enough to keep history.

### JSX renderer

Pages use `hono/jsx` (not React). `tsconfig.json` sets `"jsx": "react-jsx"` + `"jsxImportSource": "hono/jsx"`. `dangerouslySetInnerHTML` works the same way as React. Don't add react/react-dom — there's no client-side JS framework here.
