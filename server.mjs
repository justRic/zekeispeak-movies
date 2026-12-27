// # zekeispeak server — file: server.mjs, runtime: Node 18.17+ (zero dependencies)
// Static site + TMDB catalog proxy + AniList anime catalog + Tako player relay mounted at <PLAYER_BASE>/* (default /stream).
import http from "node:http";
import { createReadStream, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { gzipSync } from "node:zlib";
import { playerProxy, playerBase, isPlayerPath } from "./player-proxy.mjs";
import { createAdmin, renderMaintenanceHtml } from "./admin.mjs";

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
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || "data");
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || "").trim();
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

// Public maintenance page: 503 + Retry-After, no-store, never indexed.
function sendMaintenancePage(req, res, maint) {
  const body = Buffer.from(renderMaintenanceHtml(maint), "utf8");
  res.writeHead(503, {
    "content-type": "text/html; charset=utf-8",
    "content-length": body.length,
    "cache-control": "no-store",
    "retry-after": "60",
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  if (req.method === "HEAD") return res.end();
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
  admin.stats.stream++;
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

// ---------------------------------------------------------------------------
// Anime catalog — AniList GraphQL (public, no key). Tako plays by AniList id.
// ---------------------------------------------------------------------------
const ANILIST_URL = "https://graphql.anilist.co";
const ANIME_PER_PAGE = 24;
const ANIME_LIST_TTL = 60 * 1000;
const ANIME_DETAIL_TTL = 10 * 60 * 1000;
const ANIME_CACHE_MAX = 200;
const animeCache = new Map();

const ANIME_FIELDS = `
  id
  title { romaji english native }
  coverImage { extraLarge large }
  bannerImage
  format
  episodes
  duration
  status
  season
  seasonYear
  startDate { year }
  averageScore
  popularity
  favourites
  genres
  description(asHtml: false)
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode timeUntilAiring }
`;

const ANIME_LIST_QUERY = `query ($page: Int, $perPage: Int, $sort: [MediaSort], $format: MediaFormat, $season: MediaSeason, $seasonYear: Int, $search: String) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { currentPage lastPage hasNextPage }
    media(type: ANIME, isAdult: false, sort: $sort, format: $format, season: $season, seasonYear: $seasonYear, search: $search) {
      ${ANIME_FIELDS}
    }
  }
}`;

const ANIME_DETAIL_QUERY = `query ($id: Int) {
  Media(id: $id, type: ANIME) { ${ANIME_FIELDS} }
}`;

const ANIME_CATS = {
  trending: { sort: ["TRENDING_DESC"] },
  popular: { sort: ["POPULARITY_DESC"] },
  top: { sort: ["SCORE_DESC"] },
  season: { sort: ["POPULARITY_DESC"], season: true },
  movies: { sort: ["POPULARITY_DESC"], format: "MOVIE" },
};

function currentSeason() {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const season = month <= 3 ? "WINTER" : month <= 6 ? "SPRING" : month <= 9 ? "SUMMER" : "FALL";
  return { season, seasonYear: now.getUTCFullYear() };
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    // AniList synopses often end with a credit line; it reads as clutter on a shelf card.
    .replace(/\s*\((?:Source|Sources):[^)]*\)\s*$/i, "")
    .replace(/\s*\[Written by [^\]]*\]\s*$/i, "")
    .trim();
}

function animeEpisodes(media) {
  const known = Number(media.episodes) || 0;
  if (known > 0) return known;
  const next = Number(media.nextAiringEpisode && media.nextAiringEpisode.episode) || 0;
  return next > 1 ? next - 1 : null;
}

function normalizeAnime(media) {
  const titles = media.title || {};
  const title = titles.english || titles.romaji || titles.native || "Untitled";
  const altTitle = titles.romaji && titles.romaji !== title ? titles.romaji : "";
  const score = Number(media.averageScore) || 0;
  return {
    key: `anime:${media.id}`,
    id: media.id,
    type: "anime",
    title,
    altTitle,
    date: "",
    year: media.seasonYear || (media.startDate && media.startDate.year) || null,
    overview: stripHtml(media.description || ""),
    poster: (media.coverImage && (media.coverImage.extraLarge || media.coverImage.large)) || null,
    backdrop: media.bannerImage || (media.coverImage && (media.coverImage.extraLarge || media.coverImage.large)) || null,
    rating: score > 0 ? Math.round(score) / 10 : null,
    votes: media.favourites || media.popularity || 0,
    genres: Array.isArray(media.genres) ? media.genres : [],
    format: media.format || null,
    episodes: animeEpisodes(media),
    duration: Number(media.duration) || null,
    status: media.status || "",
    studios: ((media.studios && media.studios.nodes) || []).map((s) => s && s.name).filter(Boolean),
  };
}

async function anilistRequest(query, variables) {
  const r = await fetch(ANILIST_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
  });
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON upstream error */ }
  if (!r.ok || !data || (Array.isArray(data.errors) && data.errors.length)) {
    const err = new Error(`anilist ${r.status}${data && data.errors && data.errors[0] ? `: ${data.errors[0].message}` : ""}`);
    err.status = r.status;
    throw err;
  }
  return data.data;
}

// Short in-memory cache: spares AniList's rate limit, keeps a stale shelf to serve if it 429s.
function cachedAnime(cacheKey, ttlMs, load) {
  const now = Date.now();
  const hit = animeCache.get(cacheKey);
  if (hit && hit.exp > now) return Promise.resolve(hit.value);
  return load()
    .then((value) => {
      if (animeCache.size >= ANIME_CACHE_MAX) animeCache.delete(animeCache.keys().next().value);
      animeCache.set(cacheKey, { at: now, exp: now + ttlMs, value, staleUntil: now + Math.max(ttlMs * 30, 30 * 60 * 1000) });
      return value;
    })
    .catch((err) => {
      const stale = animeCache.get(cacheKey);
      if (stale && stale.staleUntil > now) return stale.value;
      throw err;
    });
}

// ---------------------------------------------------------------------------
// Live TV catalog — Tako's channel list + filters, proxied so TAKO_KEY stays server-side.
// ---------------------------------------------------------------------------
const LIVE_TTL = 60 * 1000;
const LIVE_META_TTL = 30 * 60 * 1000;
const LIVE_STATUSES = new Set(["all", "online", "unknown", "offline"]);
const LIVE_SORTS = new Set(["name", "country"]);

function takoConfigured() {
  return Boolean(TAKO_KEY && API_ORIGIN && !/^YOUR_/.test(API_ORIGIN));
}

async function takoLive(req, pathname, params) {
  const target = new URL(API_ORIGIN + "/stream/live/" + pathname);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") target.searchParams.set(k, String(v));
  }
  const headers = { "x-tako-proxy": TAKO_KEY, accept: "application/json" };
  const ip = clientIp(req);
  if (ip && /^[\x21-\x7e]{2,45}$/.test(ip)) headers["x-tako-viewer-ip"] = ip;
  const r = await fetch(target, { headers, signal: AbortSignal.timeout(12000) });
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON upstream error */ }
  if (!r.ok) {
    const err = new Error(`tako live ${r.status}: ${(data && data.error && data.error.message) || pathname}`);
    err.status = r.status;
    err.code = data && data.error && data.error.code;
    err.retryAfter = r.headers.get("retry-after") || "";
    throw err;
  }
  return data || {};
}

function cleanLiveFilters(url) {
  const p = url.searchParams;
  const out = { page: 1, per_page: 24, sort: "name" };
  const page = parseInt(p.get("page") || "1", 10);
  out.page = Number.isFinite(page) ? Math.min(Math.max(page, 1), 10000) : 1;
  const perPage = parseInt(p.get("per_page") || "24", 10);
  out.per_page = Number.isFinite(perPage) ? Math.min(Math.max(perPage, 1), 100) : 24;
  const category = (p.get("category") || "").trim().slice(0, 40);
  if (category) out.category = category;
  const country = (p.get("country") || "").trim().toUpperCase().slice(0, 2);
  if (/^[A-Z]{2}$/.test(country)) out.country = country;
  const language = (p.get("language") || "").trim().toLowerCase();
  if (/^[a-z]{2,3}$/.test(language)) out.language = language;
  const q = (p.get("q") || "").trim().slice(0, 100);
  if (q) out.q = q;
  const status = (p.get("status") || "").trim().toLowerCase();
  if (LIVE_STATUSES.has(status) && status !== "all") out.status = status;
  const sort = (p.get("sort") || "name").trim().toLowerCase();
  out.sort = LIVE_SORTS.has(sort) ? sort : "name";
  return out;
}

function normalizeChannel(raw) {
  const id = String(raw.id);
  const name = String(raw.name || "Untitled channel");
  return {
    key: `live:${id}`,
    id,
    type: "live",
    title: name,
    name,
    country: raw.country || "",
    countryName: raw.country_name || "",
    flag: raw.flag || "",
    category: raw.category || "",
    languages: Array.isArray(raw.languages) ? raw.languages.slice(0, 6) : [],
    status: raw.status || "unknown",
    height: Number(raw.height) || null,
  };
}

async function handleLiveCatalog(req, res, url) {
  const dump = (status, data, extra) => sendJson(res, status, data, extra);
  if (!takoConfigured()) return dump(503, { error: "tako_not_configured", message: "Set TAKO_KEY and API_ORIGIN in .env" });
  const feed = url.searchParams.get("feed");

  try {
    if (feed === "live_meta") {
      const meta = await cachedAnime("live:meta", LIVE_META_TTL, async () => {
        const [cats, countries] = await Promise.all([
          takoLive(req, "categories", {}),
          takoLive(req, "countries", {}),
        ]);
        return {
          categories: (cats.categories || []).map((c) => ({ name: String(c.name || ""), channels: Number(c.channels) || 0 })).filter((c) => c.name),
          countries: (countries.countries || []).map((c) => ({ code: String(c.code || ""), name: String(c.name || ""), flag: String(c.flag || ""), channels: Number(c.channels) || 0 })).filter((c) => c.code),
        };
      });
      return dump(200, meta);
    }

    const filters = cleanLiveFilters(url);
    const cacheKey = "live:channels:" + JSON.stringify(filters);
    const raw = await cachedAnime(cacheKey, LIVE_TTL, () => takoLive(req, "channels", filters));
    const channels = Array.isArray(raw.channels) ? raw.channels : [];
    return dump(200, {
      feed: "live",
      page: Number(raw.page) || filters.page,
      per_page: Number(raw.per_page) || filters.per_page,
      total: Number(raw.total) || channels.length,
      pages: Number(raw.pages) || 1,
      updated_at: Number(raw.updated_at) || null,
      filters,
      items: channels.map(normalizeChannel),
    });
  } catch (err) {
    const status = err && err.status;
    if (status === 404) return dump(404, { error: "not_found" });
    if (status === 422) return dump(400, { error: "bad_request", message: err.code || "invalid_request" });
    if (status === 429 || status === 503) {
      const retry = err.retryAfter ? { "retry-after": err.retryAfter } : {};
      return dump(503, { error: "unavailable", retryAfter: Number(err.retryAfter) || 5 }, retry);
    }
    console.error("[live]", err?.message || err);
    return dump(502, { error: "tako_unreachable" });
  }
}

async function handleCatalog(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
  }

  const feed = url.searchParams.get("feed") || "trending";
  admin.noteCatalog(feed);
  if (feed === "live" || feed === "live_meta") return handleLiveCatalog(req, res, url);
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
    if (feed === "anime") {
      const category = url.searchParams.get("category") || "trending";
      const cat = Object.hasOwn(ANIME_CATS, category) ? ANIME_CATS[category] : null;
      if (!cat) return sendJson(res, 400, { error: "bad_category" });
      const vars = { page, perPage: ANIME_PER_PAGE, sort: cat.sort };
      if (cat.format) vars.format = cat.format;
      if (cat.season) Object.assign(vars, currentSeason());
      const data = await cachedAnime(`list:${category}:${page}`, ANIME_LIST_TTL, () => anilistRequest(ANIME_LIST_QUERY, vars));
      const info = (data && data.Page && data.Page.pageInfo) || {};
      const items = ((data && data.Page && data.Page.media) || []).map(normalizeAnime);
      return dump(200, {
        feed,
        category,
        page: info.currentPage || page,
        total_pages: Math.min(info.lastPage || 1, 100),
        items,
      });
    }

    if (feed === "search" && url.searchParams.get("type") === "anime") {
      const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
      if (!q) return dump(200, { feed, page: 1, total_pages: 0, items: [] });
      const vars = { page, perPage: ANIME_PER_PAGE, sort: ["SEARCH_MATCH"], search: q };
      const data = await cachedAnime(`search:${q.toLowerCase()}:${page}`, ANIME_LIST_TTL, () => anilistRequest(ANIME_LIST_QUERY, vars));
      const info = (data && data.Page && data.Page.pageInfo) || {};
      const items = ((data && data.Page && data.Page.media) || []).map(normalizeAnime);
      return dump(200, {
        feed,
        page: info.currentPage || page,
        total_pages: Math.min(info.lastPage || 1, 100),
        items,
      });
    }

    if (feed === "details" && url.searchParams.get("type") === "anime") {
      const id = parseInt(url.searchParams.get("id") || "", 10);
      if (!Number.isFinite(id) || id <= 0) return sendJson(res, 400, { error: "bad_id" });
      let data;
      try {
        data = await cachedAnime(`detail:${id}`, ANIME_DETAIL_TTL, () => anilistRequest(ANIME_DETAIL_QUERY, { id }));
      } catch (err) {
        if (err && err.status === 404) return sendJson(res, 404, { error: "not_found" });
        throw err;
      }
      if (!data || !data.Media) return sendJson(res, 404, { error: "not_found" });
      const item = normalizeAnime(data.Media);
      item.runtime = Number(data.Media.duration) || null;
      return dump(200, { feed, item });
    }

    if (!TMDB_KEY) return sendJson(res, 503, { error: "tmdb_not_configured", message: "Set TMDB_KEY in .env" });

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
    const isAnime = feed === "anime" || url.searchParams.get("type") === "anime";
    return sendJson(res, 502, { error: isAnime ? "anilist_unreachable" : "tmdb_unreachable" });
  }
}

// ---------------------------------------------------------------------------
// Admin API + site settings (see admin.mjs)
// ---------------------------------------------------------------------------
function cacheList() {
  const now = Date.now();
  const entries = [];
  for (const [key, entry] of animeCache) {
    const at = Number(entry.at) || now;
    entries.push({
      key,
      ageSec: Math.max(0, Math.round((now - at) / 1000)),
      ttlSec: Math.max(1, Math.round(((Number(entry.exp) || now) - at) / 1000)),
      expired: Number(entry.exp) <= now,
    });
  }
  if (genreCache) {
    entries.push({
      key: "tmdb:genres",
      ageSec: Math.max(0, Math.round((now - (genreCache.exp - GENRE_TTL)) / 1000)),
      ttlSec: Math.round(GENRE_TTL / 1000),
      expired: genreCache.exp <= now,
    });
  }
  return entries.sort((a, b) => a.key.localeCompare(b.key));
}

function cacheClear(key) {
  if (key === "tmdb:genres") {
    const had = Boolean(genreCache);
    genreCache = null;
    return { cleared: had ? 1 : 0, genre: had };
  }
  if (key) return { cleared: animeCache.delete(key) ? 1 : 0, genre: false };
  const cleared = animeCache.size + (genreCache ? 1 : 0);
  animeCache.clear();
  genreCache = null;
  return { cleared, genre: true };
}

async function runDiagnostics() {
  const checks = [];
  const timed = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      checks.push({ name, ok: true, ms: Date.now() - t0, detail: String(detail || "ok") });
    } catch (err) {
      checks.push({ name, ok: false, ms: Date.now() - t0, detail: String((err && err.message) || err).slice(0, 200) });
    }
  };
  await Promise.all([
    timed("Settings storage", async () => {
      const result = await admin.probeStorage();
      if (!result.ok) throw new Error(result.detail);
      return result.detail;
    }),
    timed("TMDB catalog", async () => {
      if (!TMDB_KEY) throw new Error("TMDB_KEY is not set");
      const data = await tmdb("/genre/movie/list");
      return `${(data.genres || []).length} genres`;
    }),
    timed("AniList catalog", async () => {
      const data = await anilistRequest("query { Page(perPage: 1) { media(type: ANIME, isAdult: false) { id } } }", {});
      if (!data || !data.Page || !data.Page.media || !data.Page.media.length) throw new Error("empty answer");
      return "reachable";
    }),
    timed("Tako live API", async () => {
      if (!takoConfigured()) throw new Error("TAKO_KEY or API_ORIGIN is not set");
      const data = await takoLive({ headers: {}, socket: {} }, "categories", {});
      return `${(data.categories || []).length} categories`;
    }),
    timed("Player relay", async () => {
      if (!TAKO_KEY || !API_ORIGIN) throw new Error("TAKO_KEY or API_ORIGIN is not set");
      const r = await fetch(API_ORIGIN + "/stream/play/movie/550", {
        method: "HEAD",
        headers: { "x-tako-proxy": TAKO_KEY },
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      if (r.status === 401 || r.status === 403) throw new Error(`key rejected (${r.status})`);
      return `upstream answered ${r.status}${r.status >= 300 && r.status < 400 ? " → embed redirect" : ""}`;
    }),
  ]);
  return checks;
}

const admin = createAdmin({
  root: ROOT,
  dataDir: DATA_DIR,
  password: ADMIN_PASSWORD,
  playerBase: PLAYER_BASE,
  apiOrigin: API_ORIGIN,
  hasTakoKey: Boolean(TAKO_KEY),
  hasTmdbKey: Boolean(TMDB_KEY),
  siteUrl: SITE_URL,
  hooks: {
    cacheList,
    cacheClear,
    genreCached: () => Boolean(genreCache),
    diag: runDiagnostics,
  },
});
admin.attachConsole();
console.log(ADMIN_PASSWORD
  ? "[zekeispeak] admin: /admin (password required)"
  : "[zekeispeak] admin: /admin (localhost only - set ADMIN_PASSWORD to unlock remotely)");
console.log(`[zekeispeak] settings: ${admin.storage === "kv" ? "Upstash Redis shared store" : DATA_DIR + "/settings.json"}${admin.maintenanceEnv ? " | MAINTENANCE_MODE env is ON" : ""}`);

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

  // Admin page: never cached, never indexed, never framed. The API behind it enforces auth.
  if (pathname === "/admin" || pathname === "/admin/" || pathname === "/admin/index.html") {
    let html;
    try { html = await readFile(path.join(PUBLIC_DIR, "admin.html")); }
    catch { return sendJson(res, 404, { error: "not_found" }); }
    return sendStatic(req, res, 200, {
      ...baseHeaders,
      "content-type": "text/html; charset=utf-8",
      "content-length": html.length,
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    }, html);
  }
  if (pathname === "/admin.html") {
    res.writeHead(302, { location: "/admin", "cache-control": "no-store" });
    return res.end();
  }

  if (pathname === "/robots.txt") {
    const lines = ["User-agent: *", "Allow: /", "Disallow: /stream/", "Disallow: /api/", "Disallow: /admin"];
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
  admin.stats.requests++;
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || "localhost"}`); }
  catch { return sendJson(res, 400, { error: "bad_url" }); }

  if (url.pathname === "/api/admin" || url.pathname.startsWith("/api/admin/")) return admin.handle(req, res, url);

  // Maintenance mode: takes the public page, catalog and relay offline; admin, settings and
  // health stay reachable so the toggle can be turned back off. Static assets still load so
  // the cached /index.html shell can show its maintenance screen.
  const relayPath = isPlayerPath(url.pathname, PLAYER_BASE);
  // Compare the decoded, slash-trimmed, case-folded path so /%69ndex.html, /index%2ehtml,
  // /index.html/ and /INDEX.HTML can't slip past the maintenance guard on any filesystem.
  let printed = url.pathname;
  try { printed = decodeURIComponent(printed); } catch { /* keep raw */ }
  printed = path.posix.normalize(printed.replace(/\\/g, "/")).replace(/\/+$/, "").toLowerCase() || "/";
  const pagePath = printed === "/" || printed === "/index.html";
  if (pagePath || relayPath || url.pathname === "/api/catalog") {
    const maint = await admin.maintenanceState();
    if (maint.enabled) {
      // Signed-in admin can still search the catalog for Hero picks while maintenance is on.
      const adminBypass = url.pathname === "/api/catalog" && req.headers["x-zeke-admin"] === "1" && admin.isAuthed(req);
      if (!adminBypass) {
        if (pagePath) return sendMaintenancePage(req, res, maint);
        return sendJson(res, 503, { error: "maintenance", message: maint.message }, { "retry-after": "60" });
      }
    }
  }

  if (relayPath) return handlePlayer(req, res);
  if (url.pathname === "/api/catalog") return handleCatalog(req, res, url);
  if (url.pathname === "/api/settings") {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
    return sendJson(res, 200, await admin.publicSettings());
  }
  if (url.pathname === "/api/health") {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
    return sendJson(res, 200, {
      ok: true,
      takoKey: Boolean(TAKO_KEY),
      apiOrigin: Boolean(API_ORIGIN && !/^YOUR_/.test(API_ORIGIN)),
      tmdb: Boolean(TMDB_KEY),
      anime: true,
      live: takoConfigured(),
      playerBase: PLAYER_BASE,
    });
  }
  return handleStatic(req, res, url);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
  console.log(`[zekeispeak] http://${shown}:${PORT}  |  player relay ${PLAYER_BASE}/*  |  catalog /api/catalog`);
});
