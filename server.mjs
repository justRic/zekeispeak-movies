// # zekeispeak server — file: server.mjs, runtime: Node 18.17+ (zero dependencies)
// Static site + TMDB catalog proxy + Tako player relay mounted at <PLAYER_BASE>/* (default /stream).
import http from "node:http";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { gzipSync } from "node:zlib";
import { playerProxy, playerBase, isPlayerPath } from "./player-proxy.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");

// Minimal .env loader (KEY=value per line, optional quotes). Existing process.env wins.
const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const API_ORIGIN = (process.env.TAKO_API_ORIGIN || process.env.API_ORIGIN || "").trim();
const TAKO_KEY = (process.env.TAKO_KEY || "").trim();
const TMDB_KEY = (process.env.TMDB_KEY || "").trim();
const PLAYER_BASE = playerBase(process.env.PLAYER_BASE || "/stream");
const SITE_URL = (process.env.SITE_URL || "").trim().replace(/\/+$/, "");
const HAS_OG = existsSync(path.join(PUBLIC_DIR, "og.png"));
const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p";

if (!TAKO_KEY) console.warn("[zekeispeak] TAKO_KEY missing - /stream/* will answer 502");
if (!API_ORIGIN) console.warn("[zekeispeak] API_ORIGIN missing - set it in .env, /stream/* answers 502 until then");
if (!TMDB_KEY) console.warn("[zekeispeak] TMDB_KEY missing - /api/catalog answers 503, site falls back to its built-in list");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, data, extra = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(body);
}

function viewerFromCookie(req) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== "zeke_viewer") continue;
    const raw = part.slice(i + 1).trim();
    try { return decodeURIComponent(raw); } catch { return raw; }
  }
  return undefined;
}

function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  const first = (Array.isArray(xff) ? xff[0] : xff || "").split(",")[0].trim();
  return (first || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
}

// ---------------------------------------------------------------------------
// /stream/* — everything Tako's player needs, relayed by playerProxy()
// ---------------------------------------------------------------------------
async function handlePlayer(req, res) {
  const host = req.headers.host || `localhost:${PORT}`;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    try { headers.set(name, Array.isArray(value) ? value.join(", ") : String(value)); } catch { /* skip unsettable */ }
  }

  const abort = new AbortController();
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });

  let body;
  if (req.method !== "GET" && req.method !== "HEAD") body = Readable.toWeb(req);

  let request;
  try {
    request = new Request(new URL(req.url, `http://${host}`), {
      method: req.method,
      headers,
      body,
      duplex: body ? "half" : undefined,
      signal: abort.signal,
    });
  } catch {
    return sendJson(res, 400, { error: "bad_request" });
  }

  let response;
  try {
    response = await playerProxy(request, {
      API_ORIGIN,
      TAKO_KEY,
      viewerIp: clientIp(req),
      viewer: viewerFromCookie(req),
      base: PLAYER_BASE,
    });
  } catch (err) {
    console.error("[stream] proxy threw:", err?.message || err);
    if (!res.headersSent) return sendJson(res, 502, { error: "bad_gateway" });
    return res.destroy();
  }

  const out = {};
  for (const [k, v] of response.headers) out[k] = v;
  res.writeHead(response.status, out);
  if (req.method === "HEAD" || !response.body) return res.end();

  try {
    await pipeline(Readable.fromWeb(response.body), res);
  } catch (err) {
    if (err?.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error("[stream] pipe:", err?.message || err);
    res.destroy();
  }
}

// ---------------------------------------------------------------------------
// /api/catalog — TMDB stays key-side on the server; browser gets normalized JSON
// ---------------------------------------------------------------------------
const GENRE_TTL = 12 * 60 * 60 * 1000;
let genreCache = null;

function tmdbUrl(pathname, params = {}) {
  const url = new URL(TMDB_BASE + pathname);
  url.searchParams.set("api_key", TMDB_KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  return url;
}

async function tmdb(pathname, params) {
  const r = await fetch(tmdbUrl(pathname, params), {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`tmdb ${r.status}`);
  return r.json();
}

async function genreMaps() {
  if (genreCache && genreCache.exp > Date.now()) return genreCache.value;
  const value = (async () => {
    const [m, t] = await Promise.all([tmdb("/genre/movie/list"), tmdb("/genre/tv/list")]);
    const map = { movie: new Map(), tv: new Map() };
    for (const g of m.genres || []) map.movie.set(g.id, g.name);
    for (const g of t.genres || []) map.tv.set(g.id, g.name);
    return map;
  })();
  genreCache = { exp: Date.now() + GENRE_TTL, value };
  value.catch(() => { genreCache = null; });
  return value;
}

function normalize(raw, maps, forcedType) {
  const type = forcedType || (raw.media_type === "tv" || (!raw.title && raw.name) ? "tv" : "movie");
  const title = raw.title || raw.name || "Untitled";
  const date = raw.release_date || raw.first_air_date || "";
  const gmap = maps ? maps[type] : null;
  const names = raw.genres
    ? raw.genres.map((g) => g.name)
    : (raw.genre_ids || []).map((id) => (gmap ? gmap.get(id) : null));
  const rating = Number(raw.vote_average || 0);
  return {
    key: `${type}:${raw.id}`,
    id: raw.id,
    type,
    title,
    date,
    year: date ? Number(String(date).slice(0, 4)) : null,
    overview: String(raw.overview || "").replace(/\s+/g, " ").trim(),
    poster: raw.poster_path ? `${IMG_BASE}/w500${raw.poster_path}` : null,
    backdrop: raw.backdrop_path ? `${IMG_BASE}/w1280${raw.backdrop_path}` : null,
    rating: rating > 0 ? Math.round(rating * 10) / 10 : null,
    votes: raw.vote_count || 0,
    genres: names.filter(Boolean),
  };
}

const LISTS = {
  movie: new Set(["popular", "top_rated", "now_playing", "upcoming"]),
  tv: new Set(["popular", "top_rated", "on_the_air", "airing_today"]),
};

async function handleCatalog(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
  }
  if (!TMDB_KEY) return sendJson(res, 503, { error: "tmdb_not_configured", message: "Set TMDB_KEY in .env" });

  const feed = url.searchParams.get("feed") || "trending";
  const page = Math.min(Math.max(parseInt(url.searchParams.get("page") || "1", 10) || 1, 1), 500);
  const dump = (status, data) => {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": feed === "details" ? "no-store" : "public, max-age=120",
      "x-content-type-options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  };

  try {
    if (feed === "trending") {
      const type = ["all", "movie", "tv"].includes(url.searchParams.get("type")) ? url.searchParams.get("type") : "all";
      const win = url.searchParams.get("window") === "day" ? "day" : "week";
      const [data, maps] = await Promise.all([tmdb(`/trending/${type}/${win}`, { page }), genreMaps().catch(() => null)]);
      const items = (data.results || [])
        .filter((r) => !r.adult && (r.media_type === "movie" || r.media_type === "tv" || type !== "all"))
        .map((r) => normalize(r, maps, type === "all" ? undefined : type));
      return dump(200, { feed, page: data.page || page, total_pages: Math.min(data.total_pages || 1, 500), items });
    }

    if (feed === "list") {
      const type = url.searchParams.get("type") === "tv" ? "tv" : "movie";
      const category = url.searchParams.get("category") || "popular";
      if (!LISTS[type].has(category)) return sendJson(res, 400, { error: "bad_category" });
      const [data, maps] = await Promise.all([tmdb(`/${type}/${category}`, { page }), genreMaps().catch(() => null)]);
      const items = (data.results || []).filter((r) => !r.adult).map((r) => normalize(r, maps, type));
      return dump(200, { feed, page: data.page || page, total_pages: Math.min(data.total_pages || 1, 500), items });
    }

    if (feed === "search") {
      const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
      if (!q) return dump(200, { feed, page: 1, total_pages: 0, items: [] });
      const [data, maps] = await Promise.all([
        tmdb("/search/multi", { query: q, page, include_adult: "false" }),
        genreMaps().catch(() => null),
      ]);
      const items = (data.results || [])
        .filter((r) => !r.adult && (r.media_type === "movie" || r.media_type === "tv"))
        .map((r) => normalize(r, maps));
      return dump(200, { feed, page: data.page || page, total_pages: Math.min(data.total_pages || 1, 500), items });
    }

    if (feed === "details") {
      const type = url.searchParams.get("type") === "tv" ? "tv" : "movie";
      const id = parseInt(url.searchParams.get("id") || "", 10);
      if (!Number.isFinite(id) || id <= 0) return sendJson(res, 400, { error: "bad_id" });
      const [data, maps] = await Promise.all([
        tmdb(`/${type}/${id}`, { append_to_response: "external_ids" }),
        genreMaps().catch(() => null),
      ]);
      const item = normalize(data, maps, type);
      item.runtime = data.runtime || (Array.isArray(data.episode_run_time) ? data.episode_run_time[0] : null) || null;
      item.tagline = data.tagline || "";
      item.status = data.status || "";
      item.votes = data.vote_count || 0;
      item.seasons = type === "tv"
        ? (data.seasons || []).map((s) => ({
            season: s.season_number,
            name: s.name || `Season ${s.season_number}`,
            episodes: s.episode_count || 0,
            air_date: s.air_date || null,
          }))
        : [];
      return dump(200, { feed, item });
    }

    return sendJson(res, 400, { error: "bad_feed" });
  } catch (err) {
    console.error("[catalog]", feed, err?.message || err);
    return sendJson(res, 502, { error: "tmdb_unreachable" });
  }
}

// ---------------------------------------------------------------------------
// Static files from ./public
// ---------------------------------------------------------------------------
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".mjs", ".svg", ".json", ".txt", ".xml", ".webmanifest"]);
// Images/fonts cache for a day; HTML, JS, CSS and JSON revalidate with ETag (304 when unchanged).
const CACHE_OK = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".svg", ".woff2"]);
const gzCache = new Map();

function gzipped(file, mtimeMs, raw) {
  const hit = gzCache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit.gz;
  const gz = gzipSync(raw, { level: 6 });
  gzCache.set(file, { mtimeMs, gz });
  return gz;
}

function escapeAttr(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Filled in at request time when SITE_URL is set, so shared links get a canonical URL and card.
function renderIndex(html) {
  if (!SITE_URL) return html;
  const origin = escapeAttr(SITE_URL);
  const tags = [
    `<link rel="canonical" href="${origin}/" />`,
    `<meta property="og:url" content="${origin}/" />`,
  ];
  if (HAS_OG) {
    tags.push(`<meta property="og:image" content="${origin}/og.png" />`);
    tags.push(`<meta property="og:image:width" content="1200" />`);
    tags.push(`<meta property="og:image:height" content="630" />`);
    tags.push(`<meta name="twitter:image" content="${origin}/og.png" />`);
    tags.push(`<meta name="twitter:card" content="summary_large_image" />`);
  }
  return html.replace("</head>", `  ${tags.join("\n  ")}\n</head>`);
}

function sendStatic(req, res, status, headers, body) {
  res.writeHead(status, headers);
  if (req.method === "HEAD" || status === 304 || !body) return res.end();
  res.end(body);
}

async function handleStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return sendJson(res, 400, { error: "bad_path" }); }
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/favicon.ico") { res.writeHead(302, { location: "/favicon.svg" }); return res.end(); }

  const baseHeaders = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "SAMEORIGIN",
  };

  if (pathname === "/robots.txt") {
    const lines = ["User-agent: *", "Allow: /", "Disallow: /stream/", "Disallow: /api/"];
    if (SITE_URL) lines.push("", `Sitemap: ${SITE_URL}/sitemap.xml`);
    const body = lines.join("\n") + "\n";
    return sendStatic(req, res, 200, { ...baseHeaders, "content-type": "text/plain; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "public, max-age=3600" }, body);
  }
  if (pathname === "/sitemap.xml") {
    if (!SITE_URL) return sendJson(res, 404, { error: "not_found" });
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${escapeAttr(SITE_URL)}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>\n</urlset>\n`;
    return sendStatic(req, res, 200, { ...baseHeaders, "content-type": "application/xml; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "public, max-age=3600" }, body);
  }

  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 404, { error: "not_found" });

  let st;
  try { st = await stat(file); } catch { return sendJson(res, 404, { error: "not_found" }); }
  if (!st.isFile()) return sendJson(res, 404, { error: "not_found" });

  const ext = path.extname(file).toLowerCase();
  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = {
    ...baseHeaders,
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": CACHE_OK.has(ext) ? "public, max-age=86400" : "no-cache",
    "etag": etag,
  };
  if (req.headers["if-none-match"] === etag) return sendStatic(req, res, 304, { ...baseHeaders, "etag": etag, "cache-control": headers["cache-control"] });

  if (COMPRESSIBLE.has(ext) && st.size < 2 * 1024 * 1024) {
    let raw = await readFile(file);
    if (pathname === "/index.html") raw = Buffer.from(renderIndex(raw.toString("utf8")), "utf8");
    const acceptsGzip = /\bgzip\b/i.test(req.headers["accept-encoding"] || "");
    const gz = acceptsGzip ? gzipped(`${file}:${st.mtimeMs}`, st.mtimeMs, raw) : null;
    if (gz && gz.length < raw.length) {
      return sendStatic(req, res, 200, { ...headers, "content-encoding": "gzip", "vary": "accept-encoding", "content-length": gz.length }, gz);
    }
    return sendStatic(req, res, 200, { ...headers, ...(acceptsGzip ? { "vary": "accept-encoding" } : {}), "content-length": raw.length }, raw);
  }

  res.writeHead(200, { ...headers, "content-length": st.size });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || "localhost"}`); }
  catch { return sendJson(res, 400, { error: "bad_url" }); }

  if (isPlayerPath(url.pathname, PLAYER_BASE)) return handlePlayer(req, res);
  if (url.pathname === "/api/catalog") return handleCatalog(req, res, url);
  if (url.pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      takoKey: Boolean(TAKO_KEY),
      apiOrigin: Boolean(API_ORIGIN && !/^YOUR_/.test(API_ORIGIN)),
      tmdb: Boolean(TMDB_KEY),
      playerBase: PLAYER_BASE,
    });
  }
  return handleStatic(req, res, url);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
  console.log(`[zekeispeak] http://${shown}:${PORT}  |  player relay ${PLAYER_BASE}/*  |  catalog /api/catalog`);
});
