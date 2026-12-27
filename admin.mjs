// # zekeispeak admin — file: admin.mjs, runtime: Node 18.17+ (zero dependencies)
// Admin API (/api/admin/*), public site settings (/api/settings), log ring and counters.
import crypto from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

export const TAB_IDS = ["trending", "movies", "tv", "top", "anime", "live"];
const SESSION_COOKIE = "zeke_admin";
const SESSION_TTL = 12 * 60 * 60 * 1000;
const LOG_MAX = 300;
const BODY_MAX = 64 * 1024;
const LOGIN_MAX_FAILS = 6;
const LOGIN_WINDOW = 5 * 60 * 1000;
const PIN_MAX = 5;
const CATALOG_KEYS_MAX = 24;
// Catalog art URLs are the only remote links that ever land in settings.json / the hero.
const IMG_RE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:tmdb\.org|anilist\.co)\//i;

const DEFAULT_WELCOME = { enabled: true, title: "zekeispeak", accent: "Movies", text: "Hope you have a great experience here." };
const DEFAULT_MAINTENANCE_MESSAGE = "We’re doing a bit of maintenance. Back in a few minutes.";

function defaultSettings() {
  return {
    siteName: "zekeispeak",
    announcement: "",
    defaultTab: "trending",
    enabledTabs: { trending: true, movies: true, tv: true, top: true, anime: true, live: true },
    welcome: { ...DEFAULT_WELCOME },
    pinned: [],
    maintenance: { enabled: false, message: DEFAULT_MAINTENANCE_MESSAGE },
    updatedAt: 0,
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Server-rendered maintenance page (503 + Retry-After). Fully self-contained so it renders
// even when the catalog APIs are dark.
export function renderMaintenanceHtml({ siteName, message } = {}) {
  const name = escapeHtml(siteName || "zekeispeak");
  const msg = escapeHtml(message || DEFAULT_MAINTENANCE_MESSAGE);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="color-scheme" content="dark" />
  <meta name="theme-color" content="#060509" />
  <meta http-equiv="refresh" content="60" />
  <title>${name} — Maintenance</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html, body { min-height: 100%; }
    body { margin: 0; background: #060509; color: #f4effb; font-family: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
    body::before { content: ""; position: fixed; inset: 0; pointer-events: none; background: radial-gradient(60% 50% at 50% 0%, rgba(124, 58, 237, 0.28), transparent 70%), radial-gradient(40% 40% at 85% 100%, rgba(168, 85, 247, 0.14), transparent 70%); }
    .maint { position: relative; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 24px; }
    .maint-card { width: min(460px, 100%); padding: 36px 30px 28px; text-align: center; border-radius: 24px; background: linear-gradient(180deg, #150f22 0%, #0d0a16 100%); border: 1px solid rgba(192, 132, 252, 0.24); box-shadow: 0 40px 90px -30px rgba(0, 0, 0, 0.95), inset 0 1px 0 rgba(255, 255, 255, 0.07); }
    .maint-brand { display: inline-flex; align-items: center; gap: 10px; margin-bottom: 22px; }
    .maint-mark { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 11px; color: #fff; background: linear-gradient(135deg, #d8b4fe 0%, #a855f7 45%, #6d28d9 100%); box-shadow: 0 10px 24px -8px rgba(168, 85, 247, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.35); }
    .maint-mark svg { width: 20px; height: 20px; display: block; }
    .maint-name { font-weight: 700; font-size: 15px; color: #f4effb; overflow-wrap: anywhere; }
    .maint-kicker { margin: 0 0 8px; color: #c4a5ea; font-size: 10.5px; font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; }
    .maint-card h1 { margin: 0; font-size: clamp(1.55rem, 4vw, 1.9rem); font-weight: 800; letter-spacing: -0.03em; line-height: 1.15; }
    .maint-text { margin: 12px auto 0; max-width: 38ch; color: #cdc3dc; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
    .maint-bar { position: relative; height: 4px; margin: 24px auto 0; width: min(180px, 70%); border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
    .maint-bar span { position: absolute; inset: 0 auto 0 0; width: 45%; border-radius: inherit; background: linear-gradient(90deg, #6d28d9, #c084fc); animation: maint-slide 1.8s ease-in-out infinite; }
    .maint-foot { margin: 14px 0 0; color: #6c6280; font-size: 12px; line-height: 1.5; }
    @keyframes maint-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(260%); } }
    @media (prefers-reduced-motion: reduce) { .maint-bar span { animation: none; width: 100%; opacity: 0.7; transform: none; } }
  </style>
</head>
<body>
  <main class="maint" role="main">
    <section class="maint-card">
      <div class="maint-brand">
        <span class="maint-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8.6 5.2c0-.9.98-1.45 1.74-1L20 10.9a1.2 1.2 0 0 1 0 2.05l-9.66 6.8c-.76.45-1.74-.1-1.74-1V5.2Z" fill="currentColor"/></svg></span>
        <span class="maint-name">${name}</span>
      </div>
      <p class="maint-kicker">Maintenance</p>
      <h1>We’re tuning things up.</h1>
      <p class="maint-text">${msg}</p>
      <div class="maint-bar" aria-hidden="true"><span></span></div>
      <p class="maint-foot">This page refreshes on its own — no need to reload.</p>
    </section>
  </main>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// settings shaping — everything from disk or the admin UI passes through here
// ---------------------------------------------------------------------------
function text(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function intOrNull(value, min, max) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

function imageUrl(value) {
  const s = typeof value === "string" ? value.trim() : "";
  return s.length <= 500 && IMG_RE.test(s) ? s : null;
}

function cleanPin(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = raw.type === "movie" || raw.type === "tv" || raw.type === "anime" ? raw.type : "";
  const id = Number(raw.id);
  const title = text(raw.title, 160);
  if (!type || !Number.isFinite(id) || id <= 0 || !title) return null;
  const rating = Number(raw.rating);
  const pin = {
    key: `${type}:${Math.trunc(id)}`,
    id: Math.trunc(id),
    type,
    title,
    date: text(raw.date, 20),
    year: intOrNull(raw.year, 1800, 2200),
    overview: text(raw.overview, 1500),
    poster: imageUrl(raw.poster),
    backdrop: imageUrl(raw.backdrop),
    rating: Number.isFinite(rating) && rating > 0 ? Math.round(rating * 10) / 10 : null,
    votes: intOrNull(raw.votes, 0, 1e12) || 0,
    genres: Array.isArray(raw.genres) ? raw.genres.map((g) => text(g, 30)).filter(Boolean).slice(0, 6) : [],
  };
  if (type === "anime") {
    pin.format = text(raw.format, 16) || null;
    pin.episodes = intOrNull(raw.episodes, 1, 5000);
    pin.altTitle = text(raw.altTitle, 160);
  }
  return pin;
}

export function coerceSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const base = defaultSettings();
  const siteName = text(src.siteName, 40) || base.siteName;

  const enabledTabs = {};
  for (const t of TAB_IDS) enabledTabs[t] = !(src.enabledTabs && src.enabledTabs[t] === false);
  if (!TAB_IDS.some((t) => enabledTabs[t])) enabledTabs.trending = true;
  const defaultTab =
    TAB_IDS.includes(src.defaultTab) && enabledTabs[src.defaultTab]
      ? src.defaultTab
      : (enabledTabs.trending ? "trending" : TAB_IDS.find((t) => enabledTabs[t]));

  const w = src.welcome && typeof src.welcome === "object" ? src.welcome : {};
  const welcome = {
    enabled: w.enabled !== false,
    title: text(w.title, 60) || siteName,
    accent: w.accent === undefined ? DEFAULT_WELCOME.accent : text(w.accent, 30),
    text: text(w.text, 200) || DEFAULT_WELCOME.text,
  };

  const pinned = [];
  const seen = new Set();
  if (Array.isArray(src.pinned)) {
    for (const rawPin of src.pinned) {
      const pin = cleanPin(rawPin);
      if (!pin || seen.has(pin.key)) continue;
      seen.add(pin.key);
      pinned.push(pin);
      if (pinned.length >= PIN_MAX) break;
    }
  }

  const mt = src.maintenance && typeof src.maintenance === "object" ? src.maintenance : {};
  const maintenance = {
    enabled: mt.enabled === true,
    message: text(mt.message, 280) || DEFAULT_MAINTENANCE_MESSAGE,
  };

  const updatedAt = Number(src.updatedAt);
  return {
    siteName,
    announcement: text(src.announcement, 280),
    defaultTab,
    enabledTabs,
    welcome,
    pinned,
    maintenance,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0,
  };
}

// ---------------------------------------------------------------------------
export function createAdmin(opts) {
  const {
    root = process.cwd(),
    dataDir,
    password = "",
    playerBase = "/stream",
    apiOrigin = "",
    hasTakoKey = false,
    hasTmdbKey = false,
    siteUrl = "",
    hooks = {},
  } = opts;

  const settingsFile = path.join(dataDir, "settings.json");
  const settingsLabel = path.relative(root, settingsFile).replace(/\\/g, "/") || "settings.json";

  const stats = { startedAt: Date.now(), requests: 0, stream: 0, errors: 0, admin: 0, catalog: Object.create(null) };
  const ring = [];
  const loginFails = new Map();

  // ------------------------------------------------------------------ log ring
  function flatten(arg) {
    if (arg instanceof Error) return arg.message || String(arg);
    if (typeof arg === "string") return arg;
    if (typeof arg === "object" && arg !== null) {
      try { return JSON.stringify(arg); } catch { return String(arg); }
    }
    return String(arg);
  }

  let recording = false;
  function recordLog(level, args) {
    if (recording) return;
    recording = true;
    try {
      const msg = args.map(flatten).join(" ").replace(/\s+/g, " ").trim().slice(0, 600);
      ring.push({ t: Date.now(), level, msg });
      if (ring.length > LOG_MAX) ring.splice(0, ring.length - LOG_MAX);
    } finally {
      recording = false;
    }
  }

  function attachConsole() {
    for (const level of ["log", "warn", "error"]) {
      const orig = console[level].bind(console);
      console[level] = (...args) => {
        recordLog(level === "log" ? "info" : level, args);
        if (level === "error") stats.errors++;
        orig(...args);
      };
    }
  }

  // ------------------------------------------------------------------ settings store
  // Shared store: Upstash Redis REST (Vercel Marketplace "Upstash for Redis" / legacy
  // Vercel KV env names). Serverless filesystems are read-only, so on Vercel this is the
  // only way admin changes (maintenance mode included) reach the live site.
  const kvUrl = String(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim().replace(/\/+$/, "");
  const kvToken = String(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  const storageKind = kvUrl && kvToken ? "kv" : "file";
  const KV_KEY = "zekeispeak:settings:v1";
  const KV_CACHE_MS = 3000;
  const KV_TIMEOUT_MS = 4000;
  const maintenanceEnv = /^(1|true|on|yes)$/i.test(String(process.env.MAINTENANCE_MODE || "").trim());

  let settings = storageKind === "kv" ? defaultSettings() : readSettingsFromDisk();
  let settingsStamp = fileStamp();
  let kvLoaded = false;
  let kvLoadedAt = 0;
  let kvWarnAt = 0;

  function fileStamp() {
    try { return statSync(settingsFile).mtimeMs; } catch { return 0; }
  }

  function readSettingsFromDisk() {
    try {
      return coerceSettings(JSON.parse(readFileSync(settingsFile, "utf8")));
    } catch (err) {
      if (err && err.code !== "ENOENT") console.warn("[admin] settings.json unreadable - using defaults:", err.code || err.message);
      return defaultSettings();
    }
  }

  async function kvRequest(pathname, init = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), KV_TIMEOUT_MS);
    try {
      const res = await fetch(`${kvUrl}${pathname}`, {
        ...init,
        headers: { authorization: `Bearer ${kvToken}`, ...(init.headers || {}) },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`kv ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function kvGet() {
    const data = await kvRequest(`/get/${encodeURIComponent(KV_KEY)}`);
    if (!data || typeof data.result !== "string" || !data.result) return null;
    return coerceSettings(JSON.parse(data.result));
  }

  async function kvSet(clean) {
    const data = await kvRequest("", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(["SET", KV_KEY, JSON.stringify(clean)]),
    });
    if (data && data.error) throw new Error("kv rejected the write");
  }

  async function currentSettings() {
    if (storageKind === "kv") {
      if (!kvLoaded || Date.now() - kvLoadedAt > KV_CACHE_MS) {
        const started = Date.now();
        try {
          const remote = await kvGet();
          settings = remote || defaultSettings();
          if (!kvLoaded) console.log("[admin] settings loaded from shared store");
          kvLoaded = true;
          kvLoadedAt = started;
        } catch (err) {
          if (Date.now() - kvWarnAt > 30000) {
            kvWarnAt = Date.now();
            console.warn("[admin] settings store unreachable:", (err && err.message) || err);
          }
          // keep the last known settings; retry after the cache window
          kvLoadedAt = Date.now() - KV_CACHE_MS;
        }
      }
      return settings;
    }
    const stamp = fileStamp();
    if (stamp && stamp !== settingsStamp) {
      settings = readSettingsFromDisk();
      settingsStamp = stamp;
    }
    return settings;
  }

  function fileWritable() {
    try {
      mkdirSync(dataDir, { recursive: true });
      const probe = path.join(dataDir, `.write-test-${process.pid}`);
      writeFileSync(probe, "ok");
      unlinkSync(probe);
      return true;
    } catch {
      return false;
    }
  }

  function canPersist() {
    return storageKind === "kv" ? true : fileWritable();
  }

  async function probeStorage() {
    if (storageKind === "kv") {
      try {
        await kvGet();
        return { ok: true, detail: "Upstash Redis reachable (shared settings store)" };
      } catch (err) {
        return { ok: false, detail: `Upstash Redis unreachable: ${(err && err.message) || err}` };
      }
    }
    if (fileWritable()) return { ok: true, detail: "data directory is writable" };
    return { ok: false, detail: "data directory is read-only" };
  }

  async function saveSettings(next) {
    const clean = coerceSettings({ ...next, updatedAt: Date.now() });
    if (storageKind === "kv") {
      try {
        await kvSet(clean);
      } catch (err) {
        console.warn("[admin] settings store save failed:", (err && err.message) || err);
        const e = new Error("settings store is unreachable");
        e.code = "EKV";
        throw e;
      }
      settings = clean;
      kvLoaded = true;
      kvLoadedAt = Date.now();
      return clean;
    }
    if (!fileWritable()) {
      const err = new Error("settings directory is not writable");
      err.code = "EROFS";
      throw err;
    }
    const tmp = `${settingsFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(clean, null, 2) + "\n", "utf8");
    renameSync(tmp, settingsFile);
    settings = clean;
    settingsStamp = fileStamp();
    return clean;
  }

  function effectiveMaintenance(s) {
    const m = (s && s.maintenance) || {};
    return {
      enabled: maintenanceEnv || m.enabled === true,
      message: m.message || DEFAULT_MAINTENANCE_MESSAGE,
      forced: maintenanceEnv,
    };
  }

  async function maintenanceState() {
    const s = await currentSettings();
    return { ...effectiveMaintenance(s), siteName: s.siteName };
  }

  // ------------------------------------------------------------------ auth
  // Local mode means a direct request from this machine in a browser at localhost.
  // Cloud runtimes (Vercel and friends) proxy externally-originated requests through a
  // loopback socket, so the socket address alone proves nothing. Require all of:
  // loopback peer, localhost Host header, no proxy forwarding headers, no cloud markers.
  const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
  const PROXY_HEADERS = [
    "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded",
    "x-vercel-id", "x-vercel-forwarded-for", "cf-connecting-ip", "true-client-ip", "x-nf-client-connection-ip",
  ];
  const CLOUD_ENV = [
    "VERCEL", "VERCEL_ENV", "TARGET_ENV", "NOW_REGION", "AWS_LAMBDA_FUNCTION_NAME", "NETLIFY",
    "CF_PAGES", "RENDER", "RAILWAY_ENVIRONMENT", "FLY_APP_NAME", "K_SERVICE", "DYNO", "HEROKU_APP_ID",
  ];

  function isLocalHost(req) {
    const host = String(req.headers.host || "").trim();
    if (!host) return false;
    let hostname;
    try { hostname = new URL(`http://${host}`).hostname.toLowerCase(); } catch { return false; }
    return LOCAL_HOSTNAMES.has(hostname);
  }

  function isLoopback(req) {
    const addr = (req.socket && req.socket.remoteAddress) || "";
    if (addr !== "127.0.0.1" && addr !== "::1" && addr !== "::ffff:127.0.0.1") return false;
    if (CLOUD_ENV.some((name) => Boolean(process.env[name]))) return false;
    if (PROXY_HEADERS.some((name) => Boolean(req.headers[name]))) return false;
    return isLocalHost(req);
  }

  function clientIp(req) {
    const real = req.headers["x-real-ip"];
    if (typeof real === "string" && real.trim()) return real.trim();
    const xff = req.headers["x-forwarded-for"];
    const first = String(Array.isArray(xff) ? xff[0] : xff || "").split(",")[0].trim();
    return first || (req.socket && req.socket.remoteAddress) || "?";
  }

  function adminMode(req) {
    if (password) return "password";
    return isLoopback(req) ? "local" : "unconfigured";
  }

  function signExp(exp) {
    return crypto.createHmac("sha256", "zekeispeak-admin-session:" + password).update(String(exp)).digest("base64url");
  }

  function makeToken() {
    const exp = Date.now() + SESSION_TTL;
    return `v1.${exp}.${signExp(exp)}`;
  }

  function verifyToken(token) {
    const m = /^v1\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(token || ""));
    if (!m) return false;
    const exp = Number(m[1]);
    if (!(exp > Date.now())) return false;
    const want = Buffer.from(signExp(exp));
    const got = Buffer.from(m[2]);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  }

  function cookieValue(req, name) {
    for (const part of String(req.headers.cookie || "").split(";")) {
      const i = part.indexOf("=");
      if (i < 0) continue;
      if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return "";
  }

  function isAuthed(req) {
    const mode = adminMode(req);
    if (mode === "local") return true;
    if (mode === "password") return verifyToken(cookieValue(req, SESSION_COOKIE));
    return false;
  }

  function passwordMatches(input) {
    const a = crypto.createHash("sha256").update(String(input)).digest();
    const b = crypto.createHash("sha256").update(password).digest();
    return crypto.timingSafeEqual(a, b);
  }

  function loginBlocked(ip) {
    const rec = loginFails.get(ip);
    if (!rec) return 0;
    if (rec.resetAt <= Date.now()) {
      loginFails.delete(ip);
      return 0;
    }
    return rec.count >= LOGIN_MAX_FAILS ? Math.ceil((rec.resetAt - Date.now()) / 1000) : 0;
  }

  function noteLoginFail(ip) {
    const now = Date.now();
    const rec = loginFails.get(ip);
    if (!rec || rec.resetAt <= now) loginFails.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW });
    else rec.count++;
    if (loginFails.size > 500) {
      for (const [k, v] of loginFails) if (v.resetAt <= now) loginFails.delete(k);
    }
  }

  // Browser fetches send x-zeke-admin; HTML forms and cross-site fetches cannot.
  function crossSite(req) {
    if (req.headers["x-zeke-admin"] !== "1") return true;
    const origin = req.headers.origin;
    if (!origin) return false;
    try { return new URL(origin).host !== req.headers.host; } catch { return true; }
  }

  // ------------------------------------------------------------------ http helpers
  function sendJson(res, status, data, extra = {}) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      ...extra,
    });
    res.end(body);
  }

  function readJson(req) {
    return new Promise((resolve) => {
      let size = 0;
      let tooBig = false;
      const chunks = [];
      req.on("data", (chunk) => {
        if (tooBig) return;
        size += chunk.length;
        if (size > BODY_MAX) {
          tooBig = true;
          chunks.length = 0;
          resolve({ error: "too_large" });
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (tooBig) return;
        if (!chunks.length) return resolve({ value: {} });
        try { resolve({ value: JSON.parse(Buffer.concat(chunks).toString("utf8")) }); }
        catch { resolve({ error: "bad_json" }); }
      });
      req.on("error", () => resolve({ error: "bad_body" }));
    });
  }

  // ------------------------------------------------------------------ routes
  async function route(req, res, url) {
    const method = req.method || "GET";
    const sub = url.pathname.replace(/^\/api\/admin\/?/, "").replace(/\/+$/, "");

    if (sub === "session") {
      if (method !== "GET" && method !== "HEAD") return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "GET" });
      const mode = adminMode(req);
      return sendJson(res, 200, {
        mode,
        authed: mode === "local" || (mode === "password" && isAuthed(req)),
        local: isLoopback(req),
        passwordConfigured: Boolean(password),
      });
    }

    if (sub === "login") {
      if (method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "POST" });
      if (crossSite(req)) return sendJson(res, 403, { error: "forbidden" });
      if (!password) return sendJson(res, 400, { error: "password_not_configured", message: "ADMIN_PASSWORD is not set; localhost needs no sign-in." });
      const ip = clientIp(req);
      const wait = loginBlocked(ip);
      if (wait) return sendJson(res, 429, { error: "too_many_attempts", retryAfter: wait }, { "retry-after": String(wait) });
      const body = await readJson(req);
      if (body.error) return sendJson(res, body.error === "too_large" ? 413 : 400, { error: body.error });
      const pass = body.value && typeof body.value.password === "string" ? body.value.password : "";
      if (!passwordMatches(pass)) {
        noteLoginFail(ip);
        console.warn("[admin] failed sign-in attempt");
        return sendJson(res, 401, { error: "bad_password" });
      }
      loginFails.delete(ip);
      const secure = req.headers["x-forwarded-proto"] === "https" || Boolean(req.socket && req.socket.encrypted);
      const cookie = `${SESSION_COOKIE}=${makeToken()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL / 1000)}${secure ? "; Secure" : ""}`;
      console.log("[admin] signed in");
      return sendJson(res, 200, { ok: true }, { "set-cookie": cookie });
    }

    if (sub === "logout") {
      if (method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" }, { allow: "POST" });
      if (crossSite(req)) return sendJson(res, 403, { error: "forbidden" });
      return sendJson(res, 200, { ok: true }, { "set-cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
    }

    const mode = adminMode(req);
    if (mode === "unconfigured") {
      return sendJson(res, 403, { error: "admin_not_configured", message: "Set ADMIN_PASSWORD to use the admin panel on this host." });
    }
    if (!isAuthed(req)) return sendJson(res, 401, { error: "unauthorized" });
    if (method !== "GET" && method !== "HEAD" && crossSite(req)) return sendJson(res, 403, { error: "forbidden" });

    if (sub === "overview" && (method === "GET" || method === "HEAD")) {
      const cache = hooks.cacheList ? hooks.cacheList() : [];
      const current = await currentSettings();
      const mem = process.memoryUsage();
      return sendJson(res, 200, {
        now: Date.now(),
        uptimeSec: Math.round((Date.now() - stats.startedAt) / 1000),
        runtime: {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          pid: process.pid,
          rss: mem.rss,
          heapUsed: mem.heapUsed,
          heapTotal: mem.heapTotal,
        },
        config: {
          takoKey: Boolean(hasTakoKey),
          apiOrigin: Boolean(apiOrigin),
          tmdbKey: Boolean(hasTmdbKey),
          playerBase,
          siteUrl: Boolean(siteUrl),
          adminPassword: Boolean(password),
          writable: canPersist(),
        },
        stats: { ...stats, catalog: { ...stats.catalog } },
        cache: { entries: cache.length, tmdbGenres: Boolean(hooks.genreCached && hooks.genreCached()) },
        logs: ring.length,
        settings: {
          file: settingsLabel,
          storage: storageKind,
          updatedAt: current.updatedAt,
          maintenanceEnabled: maintenanceEnv || current.maintenance.enabled,
          maintenanceEnv,
        },
      });
    }

    if (sub === "settings" && (method === "GET" || method === "HEAD")) {
      return sendJson(res, 200, {
        settings: await currentSettings(),
        writable: canPersist(),
        storage: storageKind,
        maintenanceEnv,
        publicUrl: (siteUrl || "https://zekeispeak-movies.vercel.app").replace(/\/+$/, ""),
      });
    }

    if (sub === "settings" && method === "PUT") {
      const body = await readJson(req);
      if (body.error) return sendJson(res, body.error === "too_large" ? 413 : 400, { error: body.error });
      const incoming = body.value && typeof body.value === "object" && body.value.settings && typeof body.value.settings === "object"
        ? body.value.settings
        : body.value;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return sendJson(res, 400, { error: "bad_settings" });
      try {
        const saved = await saveSettings(incoming);
        console.log(`[admin] settings saved (${saved.siteName}${saved.maintenance.enabled ? ", maintenance on" : ""})`);
        return sendJson(res, 200, { settings: saved, writable: true, storage: storageKind, maintenanceEnv });
      } catch (err) {
        console.error("[admin] settings save failed:", err.code || err.message);
        return sendJson(res, 503, saveFailure(err));
      }
    }

    if (sub === "settings/reset" && method === "POST") {
      try {
        const saved = await saveSettings(defaultSettings());
        console.log("[admin] settings reset to defaults");
        return sendJson(res, 200, { settings: saved, writable: true, storage: storageKind, maintenanceEnv });
      } catch (err) {
        console.error("[admin] settings reset failed:", err.code || err.message);
        return sendJson(res, 503, saveFailure(err));
      }
    }

    if (sub === "cache" && (method === "GET" || method === "HEAD")) {
      return sendJson(res, 200, {
        now: Date.now(),
        entries: hooks.cacheList ? hooks.cacheList() : [],
        genreCached: Boolean(hooks.genreCached && hooks.genreCached()),
      });
    }

    if (sub === "cache/clear" && method === "POST") {
      const body = await readJson(req);
      if (body.error) return sendJson(res, body.error === "too_large" ? 413 : 400, { error: body.error });
      const key = body.value && typeof body.value.key === "string" ? body.value.key.slice(0, 200) : "";
      const result = hooks.cacheClear ? hooks.cacheClear(key) : { cleared: 0, genre: false };
      console.log(`[admin] cache cleared (${key || "all"}): ${result.cleared}`);
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (sub === "logs" && (method === "GET" || method === "HEAD")) {
      const raw = parseInt(url.searchParams.get("limit") || "300", 10);
      const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), LOG_MAX) : LOG_MAX;
      return sendJson(res, 200, { entries: ring.slice(-limit) });
    }

    if (sub === "logs/clear" && method === "POST") {
      ring.length = 0;
      return sendJson(res, 200, { ok: true });
    }

    if (sub === "diag" && (method === "GET" || method === "HEAD")) {
      let checks = [];
      if (hooks.diag) {
        try { checks = await hooks.diag(); }
        catch (err) { checks = [{ name: "Diagnostics", ok: false, ms: 0, detail: String((err && err.message) || err) }]; }
      }
      return sendJson(res, 200, { ranAt: Date.now(), checks });
    }

    return sendJson(res, 404, { error: "not_found" });
  }

  function saveFailure(err) {
    if (err && err.code === "EKV") {
      return { error: "settings_store_unavailable", message: "The shared settings store didn’t answer, so nothing was saved. Try again in a moment." };
    }
    return { error: "settings_read_only", message: "This host’s files are read-only, so settings can’t be saved here." };
  }

  async function handle(req, res, url) {
    stats.admin++;
    try {
      await route(req, res, url);
    } catch (err) {
      console.error("[admin]", (err && err.message) || err);
      if (!res.headersSent) sendJson(res, 500, { error: "admin_error" });
      else res.destroy();
    }
  }

  return {
    handle,
    stats,
    ring,
    attachConsole,
    isAuthed,
    adminMode,
    canPersist,
    probeStorage,
    currentSettings,
    maintenanceState,
    settingsFile,
    storage: storageKind,
    maintenanceEnv,
    noteCatalog(feed) {
      const key = String(feed || "trending").replace(/[^a-z_]/gi, "").toLowerCase().slice(0, 24) || "other";
      // Arbitrary feed= values reach here before validation, so cap distinct buckets.
      if (!(key in stats.catalog) && Object.keys(stats.catalog).length >= CATALOG_KEYS_MAX) {
        stats.catalog.other = (stats.catalog.other || 0) + 1;
        return;
      }
      stats.catalog[key] = (stats.catalog[key] || 0) + 1;
    },
    async publicSettings() {
      const s = await currentSettings();
      return {
        siteName: s.siteName,
        announcement: s.announcement,
        defaultTab: s.defaultTab,
        enabledTabs: { ...s.enabledTabs },
        welcome: { ...s.welcome },
        pinned: s.pinned,
        maintenance: effectiveMaintenance(s),
        updatedAt: s.updatedAt,
      };
    },
  };
}
