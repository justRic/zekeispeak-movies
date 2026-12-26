# zekeispeak — v2

Movie & TV discovery site with a real watch path. Catalog comes from TMDB through a
server-side proxy; playback goes through the **Tako player relay** (`playerProxy`)
mounted at `/stream/*` with the app key kept on the server.

![desktop preview](docs/preview-grid.png)

More: [hero @1440](docs/preview-desktop.png) · [detail sheet](docs/preview-detail.png) · [first-visit welcome](docs/preview-welcome.png) · [continue watching](docs/preview-continue.png) · [live Tako player loaded](docs/preview-player-loaded.png) · [live playback](docs/preview-player-live.png) · [player error state](docs/preview-player-error.png) · [mobile home](docs/preview-mobile-home.png) · [mobile welcome](docs/preview-mobile-welcome.png) · [mobile detail](docs/preview-mobile-detail.png) · [mobile continue watching](docs/preview-mobile-continue.png)

Repo: <https://github.com/justRic/zekeispeak-movies> (`justRic/zekeispeak-movies`). It needs a Node host (or `npm start` locally) — GitHub Pages alone can't run `server.mjs` or the relay.

## What changed from the old zekeispeak

| Piece | Before | Now |
| --- | --- | --- |
| Movies | 20 hard-coded entries in `app.js` | Live TMDB catalog (`/api/catalog`: trending, popular movies/series, top rated, search, details) with the old 20 as offline fallback |
| Server | None (static zip) | `server.mjs` — zero-dependency Node HTTP server: static files, TMDB proxy, Tako relay |
| Video | "Watch" buttons did nothing | Detail sheet → season/episode pickers for series → player overlay loading `<PLAYER_BASE>/play/…` through the relay |
| Continue watching | None | Horizontal rail of films and series you opened, with watch time, season/episode badge, resume and remove — saved in `localStorage` |
| Welcome | None | One-time “Welcome to zekeispeak Movies” card on first visit |
| Key handling | — | `TAKO_KEY` travels only in `x-tako-proxy` from server → Tako. Never in HTML/JS |
| Icons | Text only | Inline SVG play mark + favicon (`public/favicon.svg`), star/score badges, series chips, per-type icons, monogram fallback when a poster fails |
| Artwork | None | Real TMDB posters/backdrops, lazily loaded; monogram gradient behind every poster |
| Loader | 16 jsdelivr mirrors of a 20 MB file | Gone. Mirror list deleted, no third-party loader; short boot splash in the same visual language |

## Files

```
zekeispeak/
├─ server.mjs            Node 18.17+ server (static + /api/catalog + relay mount)
├─ player-proxy.mjs      Tako relay (playerProxy, playerBase, isPlayerPath) — as supplied
├─ package.json          type: module, start script
├─ .env                  secrets for this machine (NOT for a repo/CDN)
├─ .env.example          template
├─ public/
│  ├─ index.html         page shell
│  ├─ config.js          public browser config (playerBase, catalogEndpoint)
│  ├─ styles.css         theme
│  ├─ app.js             catalog, search, detail sheet, welcome card, continue watching, player overlay
│  ├─ favicon.svg        app icon
│  └─ og.png             social share image (1200×630)
├─ .gitignore            ignores .env and logs — `.env` is never committed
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
  `og:url`/`og:image` and `sitemap.xml`; `/robots.txt` is always served (disallows `/api/` and `/stream/`).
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
TAKO_KEY=...                    # filled in
API_ORIGIN=https://tako.lyra.zip
TMDB_KEY=...                    # filled in
PORT=8787
HOST=127.0.0.1
```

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
| `GET /api/catalog?feed=details&type=tv&id=1399` | Full detail + seasons/episode counts |
| `GET /api/health` | `{ ok, takoKey, apiOrigin, tmdb, playerBase }` |
| `GET/HEAD/POST /stream/*` | Tako relay via `playerProxy()` |

`PLAYER_BASE` (env) may move the relay (`/watch`, `/media/player`, …). If you change it,
also set `playerBase` in `public/config.js`; `base` is passed into `playerProxy`
automatically by `server.mjs`. `SITE_URL` (optional) enables the canonical link, `og:url` /
`og:image` and `/sitemap.xml`.

## How playback is wired

1. A card opens the detail sheet (details are fetched lazily for runtime, seasons,
   episode counts).
2. Series get Season / Episode selects. Movies use `/stream/play/movie/1003596`;
   series use `/stream/play/tv/224377/1/1` (season/episode in the path, never shown in the UI).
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

## Notes

- The catalog API is the old movie-site TMDB key; it is server-side now. Rotate it if
  you ever exposed it.
- `.env` contains the Tako relay key — don't put this folder on a public CDN or commit
  `.env`. `.env.example` is the shareable copy.
- If Tako's dashboard gives you a different mount path than `/stream`, keep
  `TAKO_BASE = "/stream"` in `player-proxy.mjs` (Tako's side) and only change
  `PLAYER_BASE` (your side) — `playerProxy` already maps between them.
- The old `zekeispeak.zip` (20-movie discovery page) and the mirror-loader HTML are
  untouched in `Downloads`.
