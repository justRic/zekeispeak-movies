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
// Catalog art URLs are the only remote links that ever land in settings.json / the hero.
const IMG_RE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:tmdb\.org|anilist\.co)\//i;

const DEFAULT_WELCOME = { enabled: true, title: "zekeispeak", accent: "Movies", text: "Hope you have a great experience here." };

function defaultSettings() {
  return {
    siteName: "zekeispeak",
    announcement: "",
    defaultTab: "trending",
    enabledTabs: { trending: true, movies: true, tv: true, top: true, anime: true, live: true },
    welcome: { ...DEFAULT_WELCOME },
    pinned: [],
    updatedAt: 0,
  };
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

  const updatedAt = Number(src.updatedAt);
  return {
    siteName,
    announcement: text(src.announcement, 280),
    defaultTab,
    enabledTabs,
    welcome,
    pinned,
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
  let settings = readSettingsFromDisk();
  let settingsStamp = fileStamp();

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

  function currentSettings() {
    const stamp = fileStamp();
    if (stamp && stamp !== settingsStamp) {
      settings = readSettingsFromDisk();
      settingsStamp = stamp;
    }
    return settings;
  }

  function canPersist() {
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

  function saveSettings(next) {
    if (!canPersist()) {
      const err = new Error("settings directory is not writable");
      err.code = "EROFS";
      throw err;
    }
    const clean = coerceSettings({ ...next, updatedAt: Date.now() });
    const tmp = `${settingsFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(clean, null, 2) + "\n", "utf8");
    renameSync(tmp, settingsFile);
    settings = clean;
    settingsStamp = fileStamp();
    return clean;
  }

  // ------------------------------------------------------------------ auth
  function isLoopback(req) {
    const addr = (req.socket && req.socket.remoteAddress) || "";
    return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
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
      const ip = (req.socket && req.socket.remoteAddress) || "?";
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
      const current = currentSettings();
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
        settings: { file: settingsLabel, updatedAt: current.updatedAt },
      });
    }

    if (sub === "settings" && (method === "GET" || method === "HEAD")) {
      return sendJson(res, 200, { settings: currentSettings(), writable: canPersist() });
    }

    if (sub === "settings" && method === "PUT") {
      const body = await readJson(req);
      if (body.error) return sendJson(res, body.error === "too_large" ? 413 : 400, { error: body.error });
      const incoming = body.value && typeof body.value === "object" && body.value.settings && typeof body.value.settings === "object"
        ? body.value.settings
        : body.value;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return sendJson(res, 400, { error: "bad_settings" });
      try {
        const saved = saveSettings(incoming);
        console.log(`[admin] settings saved (${saved.siteName})`);
        return sendJson(res, 200, { settings: saved, writable: true });
      } catch (err) {
        console.error("[admin] settings save failed:", err.code || err.message);
        return sendJson(res, 503, { error: "settings_read_only", message: "This host’s files are read-only, so settings can’t be saved here." });
      }
    }

    if (sub === "settings/reset" && method === "POST") {
      try {
        const saved = saveSettings(defaultSettings());
        console.log("[admin] settings reset to defaults");
        return sendJson(res, 200, { settings: saved, writable: true });
      } catch (err) {
        console.error("[admin] settings reset failed:", err.code || err.message);
        return sendJson(res, 503, { error: "settings_read_only", message: "This host’s files are read-only, so settings can’t be saved here." });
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
    settingsFile,
    noteCatalog(feed) {
      const key = String(feed || "trending").replace(/[^a-z_]/gi, "").slice(0, 24) || "other";
      stats.catalog[key] = (stats.catalog[key] || 0) + 1;
    },
    publicSettings() {
      const s = currentSettings();
      return {
        siteName: s.siteName,
        announcement: s.announcement,
        defaultTab: s.defaultTab,
        enabledTabs: { ...s.enabledTabs },
        welcome: { ...s.welcome },
        pinned: s.pinned,
        updatedAt: s.updatedAt,
      };
    },
  };
}
