# zekeispeak — v2

Movie, TV, anime and live TV discovery site with a real watch path. Films and series come
from TMDB through a server-side proxy, anime comes from AniList, and live channels come from
Tako's Live TV API; playback goes through the **Tako player relay** (`playerProxy`) mounted
at `/stream/*` with the app key kept on the server.

![desktop preview](docs/preview-grid.png)

More: [hero @1440](docs/preview-desktop.png) · [detail sheet](docs/preview-detail.png) · [first-visit welcome](docs/preview-welcome.png) · [continue watching](docs/preview-continue.png) · [anime shelf](docs/preview-anime.png) · [anime detail](docs/preview-anime-sheet.png) · [live TV](docs/preview-live.png) · [live Tako player loaded](docs/preview-player-loaded.png) · [live playback](docs/preview-player-live.png) · [player error state](docs/preview-player-error.png) · [mobile home](docs/preview-mobile-home.png) · [mobile welcome](docs/preview-mobile-welcome.png) · [mobile detail](docs/preview-mobile-detail.png) · [mobile continue watching](docs/preview-mobile-continue.png) · [mobile anime](docs/preview-mobile-anime.png) · [mobile live TV](docs/preview-mobile-live.png) · [admin overview](docs/preview-admin.png) · [admin site settings](docs/preview-admin-site.png) · [admin mobile](docs/preview-admin-mobile.png) · [pinned hero + announcement](docs/preview-announce.png)

Repo: <https://github.com/justRic/zekeispeak-movies> (`justRic/zekeispeak-movies`). It needs a Node host (or `npm start` locally) — GitHub Pages alone can't run `server.mjs` or the relay.

## What changed from the old zekeispeak

| Piece | Before | Now |
| --- | --- | --- |
| Movies | 20 hard-coded entries in `app.js` | Live TMDB catalog (`/api/catalog`: trending, popular movies/series, top rated, search, details) with the old 20 as offline fallback |
| Anime | None | **Anime** shelf: AniList catalog (trending, popular, top rated, this season, movies, search, details) through `/api/catalog?feed=anime…`; episode + Sub/Dub pickers; plays `/stream/play/anime/<anilistId>/<episode>?audio=sub\|dub` |
| Live TV | None | **Live TV** shelf: Tako channels (6,000+) with search, category, country and status filters, online indicators and a `Live` pill in the player bar; plays `/stream/play/live/<channelId>?autoplay=true` |
| Server | None (static zip) | `server.mjs` — zero-dependency Node HTTP server: static files, TMDB + AniList + Live TV proxies, Tako relay |
| Video | "Watch" buttons did nothing | Detail sheet → season/episode pickers for series (episode + audio for anime) → player overlay loading `<PLAYER_BASE>/play/…` through the relay |
| Continue watching | None | Horizontal rail of films, series and anime you opened, with watch time, badge (`S1 · E4` / `Ep 3 · Dub`), resume and remove — saved in `localStorage`. Live channels are not recorded (no progress to resume) |
| Welcome | None | One-time “Welcome to zekeispeak Movies” card on first visit |
| Admin | None | `/admin` console: overview, diagnostics, site branding / announcement / shelves / welcome card, pinned hero picks, cache viewer, log ring — see [Admin panel](#admin-panel) |
| Key handling | — | `TAKO_KEY` travels only in `x-tako-proxy` from server → Tako. Never in HTML/JS |
| Icons | Text only | Inline SVG play mark + favicon (`public/favicon.svg`), star/score badges, series chips, per-type icons, monogram fallback when a poster fails |
| Artwork | None | Real TMDB posters/backdrops, lazily loaded; monogram gradient behind every poster |
| Loader | 16 jsdelivr mirrors of a 20 MB file | Gone. Mirror list deleted, no third-party loader; short boot splash in the same visual language |

## Files

```
zekeispeak/
├─ server.mjs            Node 18.17+ server (static + /api/catalog: TMDB/AniList/Live TV + relay mount + /api/settings + /api/admin/*)
├─ admin.mjs             admin console backend (auth, settings store, log ring, counters; zero dependencies)
├─ player-proxy.mjs      Tako relay (playerProxy, playerBase, isPlayerPath) — as supplied
├─ package.json          type: module, start script
├─ .env                  secrets for this machine (NOT for a repo/CDN)
├─ .env.example          template
├─ data/                 runtime store (gitignored): settings.json written by /admin
├─ public/
│  ├─ index.html         page shell
│  ├─ config.js          public browser config (playerBase, catalogEndpoint)
│  ├─ styles.css         theme
│  ├─ app.js             catalog, search, detail sheet, anime + live shelves, welcome card, continue watching, player overlay
│  ├─ admin.html         /admin console markup (served by server.mjs at /admin, never indexed)
│  ├─ admin.css          admin console theme
│  ├─ admin.js           admin console logic (gate, overview, settings, hero picks, cache, logs)
│  ├─ favicon.svg        app icon
│  └─ og.png             social share image (1200×630)
├─ .gitignore            ignores .env, data/ and logs — `.env` is never committed
└─ docs/                 screenshots from the running preview
```

## Polish pass

- **First-visit welcome** — a short card (“Welcome to zekeispeak Movies — Hope you have a great
  experience here.”) appears once after the boot splash, remembers the click in
  `localStorage` (`zekeispeak:welcome-seen`), traps Tab focus, closes on `Esc` / backdrop / “Let’s go”,
  and the `Let’s go` button is focused for keyboard users. Append `?welcome` to any URL to show it
  again (`?welcome=0` also forces it).
- **Visitor-facing copy only** — the detail sheet, footer, shelf hint and player bar no longer
  mention relay paths, `playerProxy`, keys or dev routes; the player error state shows a plain
  status code + friendly message. Server/route notes live in this README and server logs.
- **Mobile (390px)** — hero title scales with `clamp()`, meta row wraps, grid is two equal columns
  (132px minimum), sheet body stacks; no horizontal overflow (`documentElement.scrollWidth == 390`).
- **Hero** — auto-advances every 9 s across up to 5 featured titles, pauses on hover/focus, while the
  sheet/player/welcome card is open, or with `prefers-reduced-motion`. Dots reset the timer.
- **Discovery** — dynamic `document.title` per tab/search, `og:*` / `twitter:*` / `color-scheme` meta,
  `<noscript>` notice, `og.png` (1200×630) share card, optional `SITE_URL` adds canonical,
  `og:url`/`og:image` and `sitemap.xml`; `/robots.txt` is always served (disallows `/api/`, `/stream/` and `/admin`).
- **Perf** — gzip (cached in memory per file mtime) for HTML/CSS/JS/SVG/JSON, weak ETags with `304`
  on `If-None-Match`, hashed query cache-busting on CSS/JS, day-long cache for images/fonts,
  HTML/CSS/JS revalidate.
- **Headers** — `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: SAMEORIGIN` on the app shell. The Tako embed keeps its own CSP from the relay.
- **Keyboard** — `Esc` closes welcome → player → sheet in that order; closing the sheet returns focus
  to the control that opened it; the player close button receives focus when the overlay opens and
  focus returns to the opener when the player closes (unless the sheet is still up).

## Continue watching

A horizontal rail of 16:9 cards sits at the top of the browse area (above the active tab’s
heading) whenever the browser has saved entries and no search is active. Shown in
[`docs/preview-continue.png`](docs/preview-continue.png) and
[`docs/preview-mobile-continue.png`](docs/preview-mobile-continue.png).

- **Stored locally** — `localStorage["zekeispeak:continue"]`, newest first, max 12. One row per
  film; one row per series, replaced by the latest season/episode opened. No server-side profile,
  no cookies, nothing leaves the browser.
- **Only confirmed plays** — an entry is written only after the relay `HEAD` for that path answers
  2xx and the iframe is pointed at it. A title whose player fails or returns 404 is not added.
- **Watch time** — counted while the player overlay is open and the tab is visible (5 s tick,
  flushed on close, tab hide and `pagehide`; capped at 24 h). Series state resets to 0 when a new
  episode is opened. Film runtime comes from the catalog detail (fetched once if the play started
  from the hero) so the bottom progress bar fills against the real length; series don’t get a
  time-progress bar because there is no episode duration in the catalog.
- **Card** — backdrop image (falls back to the film poster, then the monogram gradient), a
  `Film` / `S1 · E4` badge, title, `Series · 18 min in` / `Film · 1h 22m in` line (or `just started`
  under a minute), a progress bar when a runtime is known, a play badge on hover (always visible on
  touch), and a `×` remove button (top-right; reveal on hover/focus, visible on touch).
- **Resume** — films open their player directly; series open `openPlayer` with the saved season and
  episode, so the path is `/stream/play/tv/<id>/<season>/<episode>` and the player bar reads
  `Title · S1 E2`.
- **Remove / Clear all** — the `×` deletes one entry and moves focus to the next card; `Clear all`
  empties the rail and shows a toast. `data-cw` attributes (`play`, `remove`) and
  `.cw-card[data-cw-type][data-cw-id]` are the hooks.
- **Touch** — the page marks `document.documentElement.is-touch` when
  `(hover: none), (pointer: coarse)` matches, so play/remove controls are visible without hover.
- **Caveats** — clearing site data or using another browser/device starts empty; watch time is wall
  clock while the overlay is open, not Tako’s internal playback position (the embed is cross-origin,
  so its `<video>` isn’t readable).
- **Anime entries** — same rail and rules, with an `Ep 3 · Dub` badge (the audio track and episode
  are kept so resume reopens the same cut). Continue Watching rows carry `type: "anime"`.

## Anime

New **Anime** nav link / shelf tab (`data-tab="anime"`). Tako plays anime by AniList numeric id and
has no catalog listing of its own, so the shelf is sourced from the public **AniList GraphQL API**
(`https://graphql.anilist.co`, no key) through `server.mjs` — the browser never calls AniList
directly. Shown in [`docs/preview-anime.png`](docs/preview-anime.png),
[`docs/preview-anime-sheet.png`](docs/preview-anime-sheet.png) and
[`docs/preview-mobile-anime.png`](docs/preview-mobile-anime.png).

- **Sub-shelves** — chips under the tabs switch the `feed=anime` category: `trending`
  (`TRENDING_DESC`), `popular` (`POPULARITY_DESC`), `top` (`SCORE_DESC`), `season` (current
  season + year, by popularity) and `movies` (`format: MOVIE`). 24 per page, `Load more` pages
  through up to 100 (AniList's cap). Cards show an `Anime` badge, score, year and first genre;
  the hero rotates through titles that have a banner image.
- **Detail sheet** — `feed=details&type=anime&id=<anilistId>` fills in the synopsis (HTML
  stripped, trailing `(Source: …)` / `[Written by …]` credits trimmed), format, episode count,
  airing status, main studio and genres. Controls: **Episode** select (1…episode count; long
  shows are capped at the count AniList reports) and **Audio** select (`Subtitled` / `Dubbed`,
  default Sub). `type: "anime"` is handled before the TMDB key guard in `handleCatalog`.
- **Playback** — `/stream/play/anime/<anilistId>/<episode>?audio=sub|dub` (relay `HEAD` first, as
  with films/series). The player bar reads `Title · Ep 3 · Dub`. AniList seasons are separate ids,
  so there is no season selector — the player handles episode navigation within the id.
- **Search** — on the Anime tab the header search becomes “Search anime…” and hits
  `feed=search&type=anime&q=…` (`SEARCH_MATCH`, up to 100 results) instead of TMDB. The anime
  chips hide while a search is active and return when it clears. The `title` search feed is
  still `feed=search&q=` for movies + series.
- **Caching / fallback** — list results cached 60 s, details 10 min (200-key in-memory map); a
  stale copy is served if AniList returns an error. If a request fails, the Anime shelf shows an
  empty state + toast rather than the built-in film list (those 20 are the movie/TV fallback).

## Live TV

New **Live TV** nav link / shelf tab (`data-tab="live"`). Channel data comes from Tako's
`GET /stream/live/*` endpoints, proxied through `server.mjs` so `TAKO_KEY` stays server-side.
Shown in [`docs/preview-live.png`](docs/preview-live.png) and
[`docs/preview-mobile-live.png`](docs/preview-mobile-live.png).

- **Shelf** — `feed=live` wraps `GET /stream/live/channels` with `page`, `per_page` (24; max 100),
  `category`, `country` (2-letter), `language`, `q`, `status` (`online` / `unknown` / `offline`;
  default from Tako excludes offline) and `sort` (`name` / `country`). 24 channels per page,
  `More channels` pages through the result set. Channel **ids are strings** (19-digit values —
  never coerced to JS Number).
- **Cards** — 16:10 tiles with the channel’s flag emoji (renders as the two-letter code on
  Windows), an `Online` / `Unchecked` / `Offline` pill, channel name and `Country · Category`.
  No poster art exists in Tako’s list response, so tiles use a per-channel gradient picked from
  the id.
- **Filters** — a filter bar under the tabs: channel-name search (`q`, debounced 360 ms),
  category select (28 categories with counts) and country select (170 countries with counts),
  both loaded once from `feed=live_meta` (`/stream/live/categories` + `/stream/live/countries`,
  cached 30 min), status select and a `Reset filters` button. The header search on the Live TV
  tab also searches channels (`q`), mirroring the live filter input; hints show the total
  (`6,517 channels …`, `47 channels match these filters`, `Searching live channels`).
- **Detail sheet** — compact variant (`.sheet.is-live`): no poster/synopsis, just the channel
  name, `Flag Country · Category · 1080p · Online/Unchecked`. `Watch now` plays directly.
- **Playback** — `/stream/play/live/<channelId>?autoplay=true`. The player bar shows a red `Live`
  pill while watching. Tako posts `progress` events with `{ live: true, behind: <seconds> }`; when
  `behind > 0` the pill turns amber and a `Back to live` button appears, which sends the
  player-bridge command `{ tako: 1, kind: "command", name: "live", args: [] }` to the iframe
  (`targetOrigin: location.origin`) and hides the button. The `message` listener only accepts
  events whose `event.source === playerFrame.contentWindow`. Off-air channels can still open;
  an `error` event shows a toast (“off the air — try another one”).
- **Not in Continue watching** — live has no saved position (`progress` carries `behind`, not a
  timeline), so live channels are neither written to nor resumed from the rail.
- **Limits / errors** — Tako caps `per_page` at 1000 and 64 concurrent requests per viewer
  address; the proxy clamps `per_page` to 100 and cleans every filter. Tako `429`/`503`
  (restart) → `503 { error: "unavailable", retryAfter }` with `Retry-After`; `404` (live off) →
  `404 { error: "not_found" }`; invalid filter (`422`) → `400`. `server.mjs` adds its own
  12 s timeout on the upstream channel calls.

## Admin panel

Open <http://127.0.0.1:8787/admin>. Dark purple console in the same visual language as the
site — [`docs/preview-admin.png`](docs/preview-admin.png),
[`docs/preview-admin-site.png`](docs/preview-admin-site.png),
[`docs/preview-admin-mobile.png`](docs/preview-admin-mobile.png).

- **Access** — on localhost (`127.0.0.1` / `::1`) `/admin` opens straight into local mode with
  no password, but only when the request really is loopback: socket peer is `127.0.0.1`/`::1`,
  the `Host` header is `localhost` / `127.0.0.1` / `[::1]`, no proxy headers (`x-forwarded-*`,
  `forwarded`, `x-real-ip`, `x-vercel-*`, `cf-connecting-ip`, …) arrived, and no cloud runtime env
  (`VERCEL`, `NETLIFY`, `RENDER`, `RAILWAY_ENVIRONMENT`, `FLY_APP_NAME`, `DYNO`, …) is set. Behind
  a proxy or on any host that forwards, local mode is off. Any other address needs `ADMIN_PASSWORD` set in the environment (locally in `.env`,
  on Vercel under Project → Settings → Environment Variables, then redeploy). The password is
  checked against `/api/admin/login`; success sets an `HttpOnly; SameSite=Strict` signed session
  cookie (`zeke_admin`, 12 h, `Secure` when the request is HTTPS). 6 wrong passwords from one
  address → `429` for 5 minutes. Without `ADMIN_PASSWORD`, `/admin` on a remote host answers
  `403 { error: "admin_not_configured" }` and the gate explains how to unlock it. Every
  non-GET admin call must carry `x-zeke-admin: 1` and a same-host `Origin` (browser fetches do;
  cross-site forms and HTML form posts cannot) → otherwise `403`.
- **Overview** — uptime, request / stream-relay / error counters, catalog calls by feed since
  boot, runtime + memory, configuration checklist (Tako key, API origin, TMDB key, relay base,
  site URL, admin mode, settings file writability — booleans only, never key values), settings
  updated time. **Run checks** probes settings storage, TMDB, AniList, Tako live categories and the
  player relay (`HEAD /stream/play/movie/550`) in parallel and reports ok / ms / detail per probe.
- **Site & welcome** — site name (header, footer, browser tab title, welcome card default),
  default shelf, which shelves (Trending / Movies / TV / Top rated / Anime / Live TV) are visible,
  announcement bar text (max 280 chars; floating bottom-left notice with dismiss — changing the
  text shows it again), welcome card toggle + title + accent word + message. Saved to
  `data/settings.json` (atomic write, `DATA_DIR` overrides the folder). The public site reads
  `GET /api/settings` at boot before its first catalog load; every field is re-validated
  server-side on save (`admin.mjs` `coerceSettings` — tab ids whitelisted, at least one shelf and
  a valid default stay on, text trimmed/control-stripped, limits enforced).
- **Maintenance mode** — the Maintenance section toggles the public site on/off. While ON, every
  visitor request to `/`, `/index.html`, `/api/catalog` and `/stream/*` gets `503` with
  `Cache-Control: no-store`, `Retry-After: 60`, `X-Robots-Tag: noindex, nofollow` and a
  self-contained HTML page (`text/html; charset=utf-8`, meta refresh 60 s) showing the site
  name and the maintenance message (max 280 chars, HTML-escaped, blank falls back to the default
  line). `/api/catalog` and the relay answer JSON `{ error: "maintenance", message }` with `503`.
  `/admin`, `/api/admin/*`, `/api/health` and `/api/settings` stay up (`/api/settings` includes
  `maintenance: { enabled, message, forced }`). A signed-in admin's catalog search (Hero picks)
  bypasses the catalog block via `x-zeke-admin: 1`. On the static-host path the public page's
  `app.js` reads `maintenance` from `/api/settings` at boot (and on any catalog `503`), overlays a
  full-screen maintenance card, polls `/api/settings` every 15 s and reloads when it turns off.
  The admin console shows a maintenance banner + nav badge while ON, a live preview card, a dirty
  marker, and a link to the public URL. `MAINTENANCE_MODE=1` (env) forces maintenance on for the
  whole deployment (toggle locked in the UI, message still editable, badge reads “Forced ON”).
- **Hero picks** — search TMDB movies/series or AniList anime through `/api/catalog`, pin up to 5
  titles, reorder with ↑ / ↓, remove with ×. Pinned titles replace the automatic hero rotation on
  every shelf except Live TV (eyebrow becomes `Featured pick`); the stored pin is a snapshot
  (title, year, overview, poster/backdrop, rating, genres, anime format/episodes/alt title) and
  only `image.tmdb.org` / `*.anilist.co` art URLs are accepted. Clear all pins to return to
  automatic picks.
- **Cache** — lists in-memory anime catalog entries (`key`, age, TTL, fresh/expired) plus the
  `tmdb:genres` entry; clear one or all to force a fresh upstream fetch on the next request.
- **Logs** — ring of the last 300 console lines since boot (newest first, levels info/warn/error,
  filter chips, 3 s auto-refresh while the section is open, clear).
- **Persistence & Vercel** — writes go to `data/settings.json` on the server filesystem
  (`data/` is gitignored) unless a shared store is configured. Set `UPSTASH_REDIS_REST_URL` +
  `UPSTASH_REDIS_REST_TOKEN` (Upstash Redis REST; legacy `KV_REST_API_URL` + `KV_REST_API_TOKEN`
  also work) and settings live in Redis under `zekeispeak:settings:v1` instead — on localhost and
  on Vercel alike, so the admin toggle sticks across deployments and cold starts. The store is
  read through a 3 s in-memory cache; `GET /api/admin/settings` / overview / diagnostics report
  `storage: "kv"` vs `"file"`. If Redis is unreachable, reads keep the last known settings and
  saves answer `503 { error: "settings_store_unavailable" }` (nothing half-written). Without a
  shared store on Vercel the function filesystem is read-only/ephemeral: the admin console still
  opens (with `ADMIN_PASSWORD`), shows overview / diagnostics / cache / logs, and the settings
  form shows a read-only notice with Save disabled; `PUT /api/admin/settings` answers
  `503 { error: "settings_read_only" }`. The panel never exposes `TAKO_KEY`, `TMDB_KEY`,
  `ADMIN_PASSWORD` or Redis tokens — only configured/not booleans.
- **Hardening** — `/admin` is served by `server.mjs` with `Cache-Control: no-store`,
  `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`;
  `/robots.txt` disallows `/admin`; JSON bodies capped at 64 KiB; settings writes use an
  `.tmp` + rename; admin responses are `no-store` JSON. Login rate limiting is keyed by the real
  client address (`x-real-ip`, else first `x-forwarded-for`, else socket). When the settings file
  changes on disk it is re-read on the next request (mtime check).

## Run

```powershell
cd C:\Users\Constance\zekeispeak
node server.mjs          # or: npm start
# http://127.0.0.1:8787
```

Node 18.17+ (global `fetch`, web streams). This machine has no system Node on PATH;
I verified the server with portable Node 22 in `%TEMP%\opencode\node-portable\...`.

`.env` is read at boot. Required values:

```ini
TAKO_KEY=...                    # filled in — relay + Live TV
API_ORIGIN=https://tako.lyra.zip
TMDB_KEY=...                    # filled in — movies/TV catalog
PORT=8787
HOST=127.0.0.1
# ADMIN_PASSWORD=...            # optional locally (localhost needs none); required on any public host
# DATA_DIR=data                 # optional — where settings.json lives (default ./data)
# MAINTENANCE_MODE=0            # optional — 1/true/on/yes forces maintenance mode on
# UPSTASH_REDIS_REST_URL=...    # optional — shared settings store (required for the toggle to stick on Vercel)
# UPSTASH_REDIS_REST_TOKEN=...
```

Anime needs no key (AniList is public) and Live TV reuses `TAKO_KEY` + `API_ORIGIN`. The admin
panel adds four optional values (`ADMIN_PASSWORD`, `DATA_DIR`, `MAINTENANCE_MODE`, Upstash REST
pair), documented in `.env.example`. On Vercel, don't set `HOST`/`PORT` — the platform provides
them; set `ADMIN_PASSWORD` there to unlock `/admin` remotely, and connect Upstash Redis
(Storage → Upstash for Redis, or copy the REST URL + token into Environment Variables) so
Maintenance mode can be toggled live; redeploy after changing env vars.

### API_ORIGIN

Set to `https://tako.lyra.zip` (origin only — no `/stream`, no trailing slash). It is the
host behind the docs guide `https://tako.lyra.zip/#api-doc-setup`; `/stream/play/*` there
rejects requests without a valid `x-tako-proxy` key and redirects to `/stream/embed/<token>`
when the key checks out. `server.mjs` forwards `<API_ORIGIN>/stream/*` to that host and
rewrites the embed redirect onto your own `/stream/embed/*`.

## Routes

| Route | Purpose |
| --- | --- |
| `GET /` + assets | Static site from `public/` (same-origin; path traversal rejected) |
| `GET /api/catalog?feed=trending&type=all&window=week&page=1` | Trending |
| `GET /api/catalog?feed=list&type=movie&category=popular` | `popular`, `top_rated`, `now_playing`, `upcoming`; tv: `popular`, `top_rated`, `on_the_air`, `airing_today` |
| `GET /api/catalog?feed=search&q=dune&page=1` | Multi search (movies + series) |
| `GET /api/catalog?feed=search&type=anime&q=one%20piece&page=1` | Anime search via AniList (`SEARCH_MATCH`) |
| `GET /api/catalog?feed=details&type=tv&id=1399` | Full detail + seasons/episode counts |
| `GET /api/catalog?feed=details&type=anime&id=16498` | Anime detail (AniList id) |
| `GET /api/catalog?feed=anime&category=trending&page=1` | Anime shelf: `trending`, `popular`, `top`, `season`, `movies` |
| `GET /api/catalog?feed=live&category=News&country=US&q=&status=online&sort=name&page=1` | Live channels via Tako (`category`, `country`, `language`, `q`, `status`, `sort`, `page`, `per_page` ≤ 100) |
| `GET /api/catalog?feed=live_meta` | Live filter menus: categories + countries with channel counts |
| `GET /api/health` | `{ ok, takoKey, apiOrigin, tmdb, anime, live, playerBase }` |
| `GET/HEAD/POST /stream/*` | Tako relay via `playerProxy()` |
| `GET /api/settings` | Public site settings consumed at boot (name, announcement, tabs, welcome, pinned hero picks, `maintenance: { enabled, message, forced }`; stays `200` during maintenance) |
| `GET /admin` | Admin console page (`admin.html`, `no-store`, `noindex`, `DENY` framing); `/admin.html` → `302 /admin` |
| `GET /api/admin/session` | `{ mode: "local" \| "password" \| "unconfigured", authed, local, passwordConfigured }` |
| `POST /api/admin/login`, `POST /api/admin/logout` | Password sign-in (sets/clears `zeke_admin` cookie); login needs `x-zeke-admin: 1` |
| `GET /api/admin/overview` | Uptime, counters, runtime, config checklist, catalog counts, cache/log counts |
| `GET/PUT /api/admin/settings`, `POST /api/admin/settings/reset` | Read / save / reset settings (PUT: `{ settings }`, `503` if storage is read-only) |
| `GET /api/admin/cache`, `POST /api/admin/cache/clear` | List cache entries / clear one (`{ key }`) or all (`{}`) |
| `GET /api/admin/logs?limit=300`, `POST /api/admin/logs/clear` | Log ring / clear |
| `GET /api/admin/diag` | Live upstream + storage probes (TMDB, AniList, Tako live, relay, settings dir) |

While maintenance mode is on, `/`, `/index.html`, `/api/catalog` and `/stream/*` answer `503`
(HTML maintenance page, or `{ error: "maintenance", message }` for API/relay; a signed-in admin's
catalog requests carrying `x-zeke-admin: 1` are let through). `/admin`, `/api/admin/*`,
`/api/settings` and `/api/health` stay available.

`PLAYER_BASE` (env) may move the relay (`/watch`, `/media/player`, …). If you change it,
also set `playerBase` in `public/config.js`; `base` is passed into `playerProxy`
automatically by `server.mjs`. `SITE_URL` (optional) enables the canonical link, `og:url` /
`og:image` and `/sitemap.xml`.

## How playback is wired

1. A card opens the detail sheet (details are fetched lazily for runtime, seasons,
   episode counts; live channels skip the fetch — the list item already has every field).
2. Series get Season / Episode selects, anime gets Episode / Audio selects (Sub/Dub), live
   channels get none. Movies use `/stream/play/movie/1003596`; series use
   `/stream/play/tv/224377/1/1`; anime uses `/stream/play/anime/16498/3?audio=dub`; live uses
   `/stream/play/live/<channelId>?autoplay=true` (paths never shown in the UI).
3. “Watch now” does a `HEAD` on that path first (15 s timeout). If the relay answers 2xx,
   the player iframe loads the same path; otherwise the overlay shows the status code and a
   plain message (“That title isn’t available right now” on 404, connection message otherwise).
4. `playerProxy`:
   - attaches `x-tako-proxy: TAKO_KEY`, `accept-encoding: identity`;
   - forwards `accept`, `accept-language`, `content-type`, `if-modified-since`,
     `if-none-match`, `if-range`, `range`, `user-agent`, `x-tako-embed-session`;
   - adds `x-tako-viewer-ip` (first `X-Forwarded-For` hop, else socket address) and
     `x-tako-viewer` (from the `zeke_viewer` cookie, 1–128 printable ASCII, else 422);
   - drops cookies and Authorization; POST bodies capped at 256 KiB (→ 413);
   - passes back `PASS_BACK` headers **untouched**, including the player's own
     `content-security-policy` — `server.mjs` does not add or merge any CSP;
   - rewrites only `/stream/embed/…` redirects onto your base; anything else → 502;
   - cache policy: `/assets/*` and `/!cover!/*` keep Tako's cache headers; everything
     else becomes `private, no-cache` (or `private, no-store` if upstream sent no-store).
5. Streams are piped, not buffered. Client disconnect aborts the upstream fetch.

## Verified

- `node --check` on `server.mjs`, `player-proxy.mjs`, `public/app.js`.
- Booted `server.mjs` (portable Node 22, port 8788): `/`, `/api/health`, TMDB search,
  `/stream` unconfigured → 502 JSON, DELETE → 405 `Allow`, encoded traversal → 404.
- End-to-end relay against a fake upstream: key header, viewer IP, viewer cookie,
  forwarded headers, dropped cookie/Authorization, redirect rewrite + off-site 502,
  CSP passthrough, `Retry-After`, HEAD, 256 KiB POST limit → 413, invalid/oversize
  viewer → 422, shared vs private cache rules. All pass.
- Browser: hero, poster grid, lazy images, tabs (Trending / Movies / TV / Top rated),
  debounced search + empty state, series sheet with season/episode selectors, player
  error overlay, Escape/close behaviour. Screenshots in `docs/`.
- **Live Tako relay (through `https://tako.lyra.zip`)**: `/api/health` reports
  `takoKey: true, apiOrigin: true, tmdb: true`; `HEAD /stream/play/movie/550`,
  `/stream/play/movie/1003596`, `/stream/play/tv/1399/1/1`, `/stream/play/tv/224377/1/1`
  all return `302` to a same-site `/stream/embed/<token>`; the embed HTML comes back
  `200` with Tako's own CSP intact and its relative assets resolve through `/stream/assets/*`.
- **Real playback**: opened Avengers: Doomsday in the browser, Tako player rendered its
  own UI (poster, server list, 480p, subtitles, duration 2:29:02), `<video>` loaded with
  duration 8942 s, and after Play `currentTime` advanced with frames rendering
  (`docs/preview-player-loaded.png`, `docs/preview-player-live.png`).
- **Polish pass (after the screenshots above were retaken)**: welcome card shows once on a
  fresh profile, focuses “Let’s go”, traps Tab, closes with `Esc`/click and writes
  `localStorage["zekeispeak:welcome-seen"] = "1"` without leaving `body.is-locked`; detail
  sheet text contains no `/stream/`, `playerProxy`, `TAKO` or relay wording; 390×844 mobile
  emulation reports `scrollWidth == clientWidth == 390`, 2 grid columns, cards 171px wide,
  hero title/meta inside 18–372px; gzip + `304` on `If-None-Match` + `no-cache` for HTML/CSS/JS
  and `public, max-age=86400` for `og.png`/images verified via HTTP; `og.png` served as
  `image/png`; `/robots.txt` and `/sitemap.xml` (with `SITE_URL` set) return 200. The relay was
  not modified: `HEAD /stream/play/movie/1003596` still answers `302 /stream/embed/<token>`
  and the embed `200`s through the server-side probe (a headless browser session from this
  IP got Tako’s own “One more step” CAPTCHA inside the iframe, passed through untouched).
- **Continue watching** (fresh headless Chrome profile, real relay): rail hidden with empty storage;
  played Avengers: Doomsday from the hero for ~6.5 s → entry saved with `runtime: 152`,
  `duration: 9120`, `seconds` ~6.8, card `Film`, `Film · just started`, 2% bar;
  reload kept the card and did **not** re-show the welcome card; resuming from the rail reloaded
  `/stream/play/movie/1003596` and grew the seconds; TV tab → first series (Eshref Tek), episode 2
  → iframe `/stream/play/tv/337372/1/2`, stored `season: 1, episode: 2`, badge `S1 · E2`, and
  resuming from the rail opened the player bar as `Eshref Tek · S1 E2`; `×` removed one card and
  focused the next, `Clear all` hid the rail and wrote `[]`. Mobile with touch emulation: 390 px
  wide, no overflow, 232 px cards, play badge `opacity 1` and remove `0.94` via `.is-touch`.
- **Anime + Live TV** (fresh headless Chrome profile, local server, real upstreams):
  - `/api/catalog?feed=anime` → 200 for all five categories (24 items/page, 100 pages cap);
    `feed=search&type=anime&q=one piece` → 200 (ONE PIECE first); `feed=details&type=anime&id=21`
    → 200 with 1180 episodes, synopsis stripped of HTML; `id=52991` → 404 `{ error: "not_found" }`.
  - Browser: Anime tab painted 24 cards with `Anime` badge, chips switched shelves
    (`Trending anime` → `Popular anime` → `This season’s anime`), hero became `Attack on Titan`
    with `Featured anime`; header search `one piece` hit the anime feed and hid the chips; detail
    sheet showed `2013 · TV · 25 episodes · Finished · WIT STUDIO · Action, Drama, Fantasy · ★ 8.5`
    with Episode + Audio selects; picking Episode 3 + Dubbed loaded
    `/stream/play/anime/16498/3?audio=dub` (`HEAD` 2xx → iframe, `Takin…` spin cleared) and
    wrote a Continue Watching card `Ep 3 · Dub` / `Anime · just started`; resuming it from the
    rail reopened `Attack on Titan · Ep 3 · Dub` on the same path. `HEAD` probes through the local
    relay for `/stream/play/anime/21/1?audio=sub|dub` and `/stream/play/anime/154587/1` all
    answered `302` to `/stream/embed/<token>`.
  - Live TV: `/api/catalog?feed=live` → 200 (24 of 6,517 default channels, `page`/`pages`/`total`,
    `per_page` clamped), `feed=live_meta` → 28 categories + 170 countries. Browser: Live TV tab
    painted 24 channel tiles (`Online`/`Unchecked` pills, country code tiles), filter bar loaded
    29 category options (incl. All) + 171 country options; `News` + `US` → 47 matches; live
    channel search `abc` → `ABC News Live` (and mirrored into the header input); reset restored
    the full shelf; `More channels` → 48 cards; bogus query `zzzzqqqxx` → `No channels match`
    empty state; channel sheet is the compact `.sheet.is-live` variant (no poster/overview);
    `Watch now` loaded `/stream/play/live/9993200092139524269?autoplay=true` with the `Live` pill
    showing and did **not** add a Continue Watching entry; a simulated in-frame `progress` event
    (`live: true, behind: 14`, `source === iframe.contentWindow`) revealed `Back to live` and
    turned the pill amber; clicking it hid the button, and `behind: 0` cleared the amber state.
    `HEAD /stream/play/live/<id>?autoplay=true` via the relay answers `302 /stream/embed/…`.
  - Mobile 390×844: Trending / Anime / Live TV tabs all `scrollWidth == 390` (no horizontal
    overflow), anime grid 2 cols, live grid 2 cols, live filter bar stacks (search + status full
    width, category + country side by side, 0 overflow), live sheet `[12, 378]` inside the
    viewport, live player bar 390 px wide with `Live` pill and title fitting.
  - Console: no errors or warnings during the full Anime + Live TV run.
  - Vercel: `/api/health` reports `anime: true, live: true` once deployed; `feed=anime`,
    `feed=live` and `feed=live_meta` are same-origin `/api/catalog` calls, so no new env vars.
- **Admin panel** (local server, fresh headless Chrome profile):
  - Local mode: `/admin` opened straight into the console (`Local mode`, no sign-out button),
    overview showed 4 stat cards + 11 configuration rows, `Run checks` returned 5 OK rows
    (Settings storage writable, TMDB 19 genres, AniList reachable, Tako live 27 categories,
    Player relay 302 → embed redirect).
  - Site & welcome: changed site name to `zeke cinema`, announcement, default shelf → Anime,
    hid TV, edited welcome title/accent/message → saved → `data/settings.json` matched; the
    welcome title input followed the site name while untouched and kept its custom value once
    edited. Public site on a fresh profile: brand/footer/tab title used `zeke cinema`, active
    tab was Anime, TV tab `hidden`+`disabled`, announcement bar visible, welcome card showed
    the custom title/accent/message; after dismissing the welcome and the announcement,
    reload kept the welcome hidden, kept the announcement dismissed, and still opened on Anime.
  - Hero picks: searched `dune` (TMDB, 12 results), pinned Dune, Breaking Bad and Attack on Titan
    (Anime source), reordered, saved; public hero became `Dune` with eyebrow `Featured pick`,
    3 hero dots (`Dune`, `Attack on Titan`, `Breaking Bad`). Cache listed
    `search:attack on titan:1` + `tmdb:genres`, `Clear all` emptied it; Logs showed the 7 boot +
    admin lines newest-first, error filter → “No lines at this level.”, Clear emptied it.
  - Mobile 390×844: overview, site, hero picks, cache, logs all `scrollWidth == 390` (0 overflow).
  - Password mode (`ADMIN_PASSWORD` set, separate test server on :8789): anonymous
    `/api/admin/overview` + `/api/admin/settings` → `401`; login without `x-zeke-admin` → `403`;
    wrong password → `401 { error: "bad_password" }`; 6 wrong → `429` with `Retry-After: 300`;
    correct password → `200` + `zeke_admin=v1.…; HttpOnly; SameSite=Strict; Max-Age=43200; Secure`
    (with `x-forwarded-proto: https`); bad/no cookie → `401`; browser gate focused the password
    field, showed “Wrong password. Try again.”, signed in (`Signed in` chip, Sign out visible,
    `document.cookie` empty), Sign out returned to the gate with the field cleared.
  - Read-only storage (`DATA_DIR` pointing at a file): `/api/admin/settings` reported
    `writable: false`, `PUT` and `reset` → `503 { error: "settings_read_only" }`, storage
    diagnostic `FAIL`; browser showed the read-only notice and disabled Save / Reset / Save hero
    picks.
  - Cross-site guard: `PUT /api/admin/settings` with no `x-zeke-admin` header → `403`, with a
    foreign `Origin: https://evil.example` → `403`. `/admin` → `200` with
    `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`,
    `Referrer-Policy: no-referrer`; `/admin.html` → `302 /admin`; `/robots.txt` disallows
    `/admin`. Zero console errors during the admin run.
  - Loopback lockdown: `GET /api/admin/session` with `Host: zekeispeak-movies.vercel.app`,
    `x-forwarded-for`, `x-vercel-id` (or cloud env like `VERCEL=1`) → `{ mode: "unconfigured",
    authed: false, local: false }`, `/api/admin/overview` + `PUT /api/admin/settings` →
    `403 { error: "admin_not_configured" }`; plain `127.0.0.1` / `localhost` still local mode.
    Password-mode login rate limit keys on `x-real-ip` / `x-forwarded-for` (bad attempts from one
    address do not lock out another), cookie `HttpOnly; SameSite=Strict; Secure` under https.
  - Maintenance mode (local file store): toggling ON → `/` and `/index.html` `503` with
    `no-store`, `Retry-After: 60`, `noindex` and the escaped message (XSS probe saved
    `<script>` → rendered `&lt;script&gt;`; blank message fell back to default), HEAD matched,
    `/api/catalog` + `/stream/*` `503 { error: "maintenance", message }`, `/api/settings` `200`
    with `maintenance.enabled: true`, `/api/health` + `/admin` + `/api/admin/overview` stayed
    `200`, admin `x-zeke-admin: 1` catalog search bypassed the block (12 rows); OFF restored
    `200`. Admin UI: state card, switch, 280 counter, dirty chip, preview card, maintenance
    banner + nav badge; mobile 390×844 0 overflow. Public static-host emulation (CDN
    `index.html` + function): boot overlay rendered the message, poll reloaded into the live
    site when turned off, and a catalog `503` mid-session popped the overlay with the new
    message. `MAINTENANCE_MODE=1`: public `503`, `/api/settings` `maintenance.forced: true`,
    switch disabled, env note shown, message still editable and applied. Zero console errors.
  - Shared store (Upstash REST mock, separate server instance): overview/diag reported
    `storage: "kv"` / `Upstash Redis (shared) · writable`, save wrote `zekeispeak:settings:v1` via
    `SET`, maintenance page survived a restart, store outage → `PUT` `503
    { error: "settings_store_unavailable" }` while the last known page stayed served, OFF restored
    `200` and persisted. All three regression suites (`mobile-check`, `cw-test`,
    `anime-live-test`) re-ran green afterwards.
  - Production (after deploying `0515785`): `/api/admin/session` →
    `{ mode: "unconfigured", authed: false, local: false, passwordConfigured: false }`;
    `/api/admin/overview`, `/logs`, `/settings`, `/diag`, `PUT /api/admin/settings` (with or
    without `x-zeke-admin`) and `POST /api/admin/login` → `403/400`, nothing `200`; `/api/settings`
    `200` with `maintenance: { enabled: false, message, forced: false }`; `/api/health` `200`;
    `/` still the live site (`200`); `/admin` `200` `no-store` + `noindex` + `DENY` with the
    Maintenance section; `/robots.txt` disallows `/admin`.

## Notes

- The catalog API is the old movie-site TMDB key; it is server-side now. Rotate it if
  you ever exposed it.
- `.env` contains the Tako relay key — don't put this folder on a public CDN or commit
  `.env`. `.env.example` is the shareable copy. If you set `ADMIN_PASSWORD` for `/admin`, keep
  it in `.env` (or the host's env vars), never in `public/`.
- `data/settings.json` is local runtime state written by `/admin` (gitignored). Delete it to
  return to defaults, or use **Reset all to defaults** in the console.
- If Tako's dashboard gives you a different mount path than `/stream`, keep
  `TAKO_BASE = "/stream"` in `player-proxy.mjs` (Tako's side) and only change
  `PLAYER_BASE` (your side) — `playerProxy` already maps between them.
- The old `zekeispeak.zip` (20-movie discovery page) and the mirror-loader HTML are
  untouched in `Downloads`.
