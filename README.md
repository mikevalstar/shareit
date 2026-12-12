# shareit

Personal sharing system: short URLs, files, code snippets, published HTML plans, polls, and photo albums, all with tracking.

Built with [Hono](https://hono.dev) + JSX SSR, SQLite via [Drizzle ORM](https://orm.drizzle.team), and [Bun](https://bun.sh).

## Features

- **Short URLs** at `/<slug>` with visit tracking (IP, UA, referer).
- **Files** at `/f/<slug>` — uploads stored on disk, downloads tracked.
- **Snippets** at `/s/<slug>` — multi-file, syntax-highlighted with Shiki. Visitors can wrap long lines and copy individual files. Link previews show the title and file count.
- **Inbox** at `/inbox` — a public file drop with private admin downloads.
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
- Single-user admin (argon2 password from env, cookie sessions).
- Responsive Tailwind v4 interface with locally hosted DM Sans and Fraunces fonts.

## Setup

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

## Routes

| Path                     | Purpose                          |
| ------------------------ | -------------------------------- |
| `/`                      | Landing with inbox and sign-in links |
| `/login`                 | Admin login                      |
| `/admin`                 | Dashboard with view counts       |
| `/admin/links`           | Manage short links + create inline |
| `/admin/files`           | Manage files + drag-drop upload  |
| `/admin/inbox`           | Review, download, and delete inbox files |
| `/admin/plans`           | View HTML plans and manage the upload key |
| `/admin/new/snippet`     | Create snippet (multi-file)      |
| `/admin/polls`           | Manage polls, open/close voting  |
| `/admin/polls/:id/results` | Per-voter results + CSV export |
| `/admin/polls/:id/results.png` | Ranked results image to share the winner |
| `/admin/albums`          | Manage albums                    |
| `/admin/albums/:id`      | Album details, photo upload, drag reorder |
| `/inbox`                 | Public inbox file drop           |
| `/:slug`                 | Public short URL redirect        |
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
| `/llms.txt`              | API guide for AI agents (no secrets) |

## Share API

Open `/admin/plans` to copy the randomly generated share key. Send it in the
`X-Share-Key` header; the same key covers plans, polls, albums, files, snippets, and short
links. `/llms.txt` documents the API for AI agents — export the key as `SHAREIT_KEY` where
the agent runs and point it at that URL, and it can share on your behalf.

### Plans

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

### Polls

JSON in, JSON out. Option and description content is Markdown or HTML.

| Method  | Path               | Purpose                                                    |
| ------- | ------------------ | ---------------------------------------------------------- |
| `POST`  | `/api/polls`       | Create: `title`, `options[]`, optional `description`, `slug`, `multi`, `closesAt` |
| `GET`   | `/api/polls/:slug` | Poll, options with ids + counts, and each voter's picks    |
| `PATCH` | `/api/polls/:slug` | Change any field; `closesAt` set to now closes, `null` reopens |

`PATCH` with `options` replaces the list: pass `{ "id", "content" }` for options to
keep (and keep their votes), plain strings for new ones. Full examples are in
[`src/assets/llms.txt`](src/assets/llms.txt).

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
in [`src/assets/llms.txt`](src/assets/llms.txt); [`src/share-api.test.ts`](src/share-api.test.ts)
covers the contract.

## Production

```bash
bun run build       # bundles Tailwind to public/app.css
bun run start       # runs the server
```

Persistent state lives in `./data` (SQLite) and `./uploads` (files and album photos, under `uploads/albums`). Back up both.
Inbox storage defaults to `./uploads/inbox`; override it with `INBOX_DIR`. The maximum
accepted inbox upload defaults to 50 MiB and can be set in bytes with `INBOX_MAX_BYTES`.
Plan HTML is stored in a `plans` directory inside the inbox storage directory.
Run `bun run db:migrate` after pulling schema changes.

## Notes

- Poll voter identity is a cookie (`shareit_voter`) refreshed on every visit; browsers cap
  cookie lifetime at 400 days. Different browsers/devices (e.g. Slack's in-app browser vs.
  desktop) are different voters — the name field is what makes duplicates visible.

- Share lists show the last seven days of activity using server-rendered bars. The dashboard shows 30 days with the latest seven highlighted.
