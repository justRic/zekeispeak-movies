// zekeispeak — catalog + Tako player front end (browser, no build step)
(() => {
  "use strict";

  const CFG = Object.assign({ playerBase: "/stream", catalogEndpoint: "/api/catalog" }, window.ZEKE_CONFIG || {});
  const PLAYER_BASE = String(CFG.playerBase || "/stream").replace(/\/+$/, "");
  const CATALOG = CFG.catalogEndpoint || "/api/catalog";
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Touch devices get the play badge / remove button without needing :hover.
  if (window.matchMedia("(hover: none), (pointer: coarse)").matches) document.documentElement.classList.add("is-touch");

  const TABS = {
    trending: {
      label: "Trending this week",
      hint: "What everyone’s watching · updated weekly",
      params: { feed: "trending", type: "all", window: "week" },
    },
    movies: {
      label: "Popular movies",
      hint: "The biggest films right now",
      params: { feed: "list", type: "movie", category: "popular" },
    },
    tv: {
      label: "Popular series",
      hint: "Binge-worthy shows, fresh episodes",
      params: { feed: "list", type: "tv", category: "popular" },
    },
    top: {
      label: "Top rated films",
      hint: "The highest rated movies of all time",
      params: { feed: "list", type: "movie", category: "top_rated" },
    },
    anime: {
      label: "Anime",
      hint: "Trending anime · sub or dub in the player",
      params: { feed: "anime", category: "trending" },
    },
    live: {
      label: "Live TV",
      hint: "Channels from around the world, live as they air",
      params: { feed: "live", per_page: 24, sort: "name" },
    },
  };

  const ANIME_CATS = {
    trending: { label: "Trending anime", hint: "What anime fans are watching right now" },
    popular: { label: "Popular anime", hint: "The most-watched anime of all time" },
    top: { label: "Top rated anime", hint: "The highest scored anime on AniList" },
    season: { label: "This season’s anime", hint: "Airing now · fresh episodes each week" },
    movies: { label: "Anime movies", hint: "Feature-length anime, ranked by popularity" },
  };

  // Original zekeispeak list — shown only when /api/catalog can't be reached.
  const FALLBACK_MOVIES = [
    { id: 1, title: "Spider-Man: Brand New Day", year: 2026, genre: "Action", desc: "Peter Parker faces a new threat that will change the Spider-Verse forever." },
    { id: 2, title: "Resident Evil", year: 2026, genre: "Horror", desc: "A reimagining of the survival horror classic set in Raccoon City." },
    { id: 3, title: "The End of Oak Street", year: 2026, genre: "Drama", desc: "A quiet neighborhood harbors a decades-old secret that surfaces one summer." },
    { id: 4, title: "The Odyssey", year: 2026, genre: "Adventure", desc: "Homer's epic brought to the big screen with breathtaking scale." },
    { id: 5, title: "Coyote vs. Acme", year: 2026, genre: "Comedy", desc: "Wile E. Coyote takes Acme Corporation to court in this animated comedy." },
    { id: 6, title: "The Love Hypothesis", year: 2026, genre: "Comedy", desc: "A PhD student and a young professor fake a relationship that turns real." },
    { id: 7, title: "Mutiny", year: 2026, genre: "Action", desc: "A crew turns against their captain on a high-stakes interstellar mission." },
    { id: 8, title: "Toy Story 5", year: 2026, genre: "Animation", desc: "Woody, Buzz and the gang return for another heartfelt adventure." },
    { id: 9, title: "Heart of the Beast", year: 2026, genre: "Drama", desc: "A former soldier confronts his past in a remote mountain town." },
    { id: 10, title: "One Last Shot", year: 2026, genre: "Crime", desc: "An aging hitman is pulled into one final job that may cost everything." },
    { id: 11, title: "UNABOMBER", year: 2026, genre: "Crime", desc: "The true story of the hunt for Ted Kaczynski." },
    { id: 12, title: "Obsession", year: 2026, genre: "Thriller", desc: "A psychologist becomes dangerously entangled with her patient." },
    { id: 13, title: "Avengers: Endgame", year: 2019, genre: "Action", desc: "The epic conclusion to the Infinity Saga." },
    { id: 14, title: "Moana", year: 2026, genre: "Animation", desc: "A new voyage across the ocean with Moana and Maui." },
    { id: 15, title: "Pinocchio: Unstrung", year: 2026, genre: "Horror", desc: "A dark reimagining of the classic wooden puppet tale." },
    { id: 16, title: "Ice Cream Man", year: 2026, genre: "Horror", desc: "Something is wrong with the ice cream truck that never leaves the neighborhood." },
    { id: 17, title: "It Ends", year: 2026, genre: "Drama", desc: "Four friends confront the consequences of a single night." },
    { id: 18, title: "Lanterns", year: 2026, genre: "Sci-Fi", desc: "Two partners investigate strange green lights and buried conspiracies.", tv: true },
    { id: 19, title: "Minions & Monsters", year: 2026, genre: "Animation", desc: "Chaos erupts when minions meet creatures from another dimension." },
    { id: 20, title: "The Odyssey: Series", year: 2026, genre: "Adventure", desc: "An extended journey through myth and sea.", tv: true },
  ];
  const FALLBACK_ITEMS = FALLBACK_MOVIES.map((m) => ({
    key: `${m.tv ? "tv" : "movie"}:${m.id}`,
    id: m.id,
    type: m.tv ? "tv" : "movie",
    title: m.title,
    year: m.year,
    date: String(m.year),
    overview: m.desc,
    poster: null,
    backdrop: null,
    rating: null,
    votes: 0,
    genres: [m.genre],
  }));

  const state = {
    tab: "trending",
    query: "",
    page: 0,
    totalPages: 1,
    items: [],
    loading: false,
    offline: false,
    featured: [],
    heroIndex: 0,
    detail: null,
    season: 1,
    episode: 1,
    animeCat: "trending",
    audio: "sub",
    playerType: "",
    live: { q: "", category: "", country: "", status: "", sort: "name" },
    liveMeta: null,
    liveMetaLoading: false,
    liveTotal: 0,
    booted: false,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    boot: $("boot"), top: $("top"), grid: $("grid"), browse: $("browse"),
    cw: $("continue"), cwRail: $("continueRail"), cwClear: $("continueClear"),
    empty: $("empty"), emptyTitle: $("emptyTitle"), emptySub: $("emptySub"), moreBtn: $("moreBtn"),
    shelfTitle: $("shelfTitle"), shelfHint: $("shelfHint"), crumbNow: $("crumbNow"),
    hero: $("hero"), heroArt: $("heroArt"), heroEyebrow: $("heroEyebrow"), heroTitle: $("heroTitle"),
    heroMeta: $("heroMeta"), heroOverview: $("heroOverview"), heroWatch: $("heroWatch"),
    heroInfo: $("heroInfo"), heroDots: $("heroDots"),
    sheet: $("sheet"), sheetHero: $("sheetHero"), sheetPoster: $("sheetPoster"), sheetKind: $("sheetKind"),
    sheetTitle: $("sheetTitle"), sheetMeta: $("sheetMeta"), sheetOverview: $("sheetOverview"),
    sheetControls: $("sheetControls"), seasonSel: $("seasonSel"), episodeSel: $("episodeSel"),
    seasonWrap: $("seasonWrap"), episodeWrap: $("episodeWrap"), audioWrap: $("audioWrap"), audioSel: $("audioSel"),
    sheetWatch: $("sheetWatch"),
    animeBar: $("animeBar"), liveBar: $("liveBar"), liveQuery: $("liveQuery"),
    liveCategory: $("liveCategory"), liveCountry: $("liveCountry"), liveStatus: $("liveStatus"), liveReset: $("liveReset"),
    player: $("player"), playerTitle: $("playerTitle"), playerLive: $("playerLive"), backToLive: $("backToLive"),
    playerSpin: $("playerSpin"), playerMsg: $("playerMsg"), playerFrame: $("playerFrame"),
    playerOpen: $("playerOpen"), playerClose: $("playerClose"),
    welcome: $("welcome"), welcomeOk: $("welcomeOk"), welcomeTitle: $("welcomeTitle"), welcomeText: $("welcomeText"),
    announce: $("announce"), announceText: $("announceText"), announceClose: $("announceClose"),
    toast: $("toast"),
    searchForm: $("searchForm"), searchInput: $("searchInput"), searchClear: $("searchClear"),
  };

  // ---------------------------------------------------------------- site settings
  // Edited from /admin and stored server-side in data/settings.json. Defaults hold if unreachable.
  const SITE_DEFAULTS = {
    siteName: "zekeispeak",
    announcement: "",
    defaultTab: "trending",
    enabledTabs: { trending: true, movies: true, tv: true, top: true, anime: true, live: true },
    welcome: { enabled: true, title: "zekeispeak", accent: "Movies", text: "Hope you have a great experience here." },
    maintenance: { enabled: false, message: "" },
  };
  const ANNOUNCE_KEY = "zekeispeak:announce-dismissed";
  const site = {
    siteName: SITE_DEFAULTS.siteName,
    announcement: "",
    defaultTab: "trending",
    enabledTabs: { ...SITE_DEFAULTS.enabledTabs },
    welcome: { ...SITE_DEFAULTS.welcome },
    maintenance: { enabled: false, message: "" },
    pinned: [],
  };

  function cleanPin(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.type !== "movie" && raw.type !== "tv" && raw.type !== "anime") return null;
    const id = Number(raw.id);
    const title = String(raw.title || "").trim();
    if (!Number.isFinite(id) || id <= 0 || !title) return null;
    return {
      ...raw,
      id,
      key: `${raw.type}:${Math.trunc(id)}`,
      title,
      year: raw.year ?? null,
      overview: typeof raw.overview === "string" ? raw.overview : "",
      genres: Array.isArray(raw.genres) ? raw.genres : [],
      poster: typeof raw.poster === "string" ? raw.poster : null,
      backdrop: typeof raw.backdrop === "string" ? raw.backdrop : null,
      rating: Number(raw.rating) > 0 ? Number(raw.rating) : null,
    };
  }

  function renderAnnounce() {
    if (!els.announce) return;
    let dismissed = "";
    try { dismissed = localStorage.getItem(ANNOUNCE_KEY) || ""; } catch { /* storage blocked */ }
    const show = Boolean(site.announcement) && dismissed !== site.announcement;
    els.announce.hidden = !show;
    if (show) els.announceText.textContent = site.announcement;
  }

  function applySiteSettings(data) {
    if (!data || typeof data !== "object") return;
    const name = String(data.siteName || "").trim().slice(0, 40) || SITE_DEFAULTS.siteName;
    site.siteName = name;
    document.querySelectorAll(".brand-word, .foot-brand > span:last-child, .boot-brand").forEach((el) => { el.textContent = name; });
    const appName = document.querySelector('meta[name="application-name"]');
    if (appName) appName.setAttribute("content", name);

    if (data.enabledTabs && typeof data.enabledTabs === "object") {
      for (const t of Object.keys(TABS)) site.enabledTabs[t] = data.enabledTabs[t] !== false;
      if (!Object.values(site.enabledTabs).some(Boolean)) site.enabledTabs.trending = true;
    }
    document.querySelectorAll("[data-tab]").forEach((b) => {
      const on = site.enabledTabs[b.dataset.tab] !== false;
      b.hidden = !on;
      b.disabled = !on;
    });
    const want = TABS[data.defaultTab] && site.enabledTabs[data.defaultTab] ? data.defaultTab : null;
    if (want) site.defaultTab = want;
    else if (!site.enabledTabs[site.defaultTab]) site.defaultTab = Object.keys(TABS).find((t) => site.enabledTabs[t]) || "trending";

    const w = data.welcome && typeof data.welcome === "object" ? data.welcome : {};
    site.welcome = {
      enabled: w.enabled !== false,
      title: String(w.title || "").trim().slice(0, 60) || name,
      accent: w.accent === undefined ? SITE_DEFAULTS.welcome.accent : String(w.accent || "").trim().slice(0, 30),
      text: String(w.text || "").trim().slice(0, 200) || SITE_DEFAULTS.welcome.text,
    };
    if (els.welcomeTitle) els.welcomeTitle.innerHTML = `${esc(site.welcome.title)}${site.welcome.accent ? ` <span>${esc(site.welcome.accent)}</span>` : ""}`;
    if (els.welcomeText) els.welcomeText.textContent = site.welcome.text;

    const mm = data.maintenance && typeof data.maintenance === "object" ? data.maintenance : {};
    site.maintenance = {
      enabled: mm.enabled === true,
      message: String(mm.message || "").trim().slice(0, 280),
    };

    site.pinned = Array.isArray(data.pinned) ? data.pinned.map(cleanPin).filter(Boolean).slice(0, 5) : [];
    site.announcement = String(data.announcement || "").trim().slice(0, 280);
    renderAnnounce();
  }

  // Maintenance screen, shown when /api/settings reports maintenance on (covers static
  // hosts where /index.html is served without hitting server.mjs). Polls settings and
  // reloads once maintenance is turned off.
  let maintTimer = 0;
  function showMaintenance() {
    if (!document.body.classList.contains("is-maint")) document.body.classList.add("is-maint");
    const bootEl = $("boot");
    if (bootEl) bootEl.hidden = true;
    let view = $("maint");
    if (!view) {
      view = document.createElement("main");
      view.id = "maint";
      view.className = "maint";
      view.innerHTML = `<section class="maint-card">
        <div class="maint-brand">
          <span class="maint-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8.6 5.2c0-.9.98-1.45 1.74-1L20 10.9a1.2 1.2 0 0 1 0 2.05l-9.66 6.8c-.76.45-1.74-.1-1.74-1V5.2Z" fill="currentColor"/></svg></span>
          <span class="maint-name" id="maintName"></span>
        </div>
        <p class="maint-kicker">Maintenance</p>
        <h1>We’re tuning things up.</h1>
        <p class="maint-text" id="maintText"></p>
        <div class="maint-bar" aria-hidden="true"><span></span></div>
        <p class="maint-foot">This page checks again on its own — no need to reload.</p>
        <button class="btn btn-primary maint-retry" id="maintRetry" type="button">Try again</button>
      </section>`;
      document.body.appendChild(view);
      $("maintRetry").addEventListener("click", () => location.reload());
    }
    view.hidden = false;
    $("maintName").textContent = site.siteName;
    $("maintText").textContent = site.maintenance.message || "We’re doing a bit of maintenance. Back in a few minutes.";
    document.title = `${site.siteName} — Maintenance`;
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", "noindex, nofollow");
    if (maintTimer) return;
    maintTimer = setInterval(() => {
      fetch("/api/settings", { headers: { accept: "application/json" }, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const on = Boolean(d && d.maintenance && d.maintenance.enabled === true);
          if (d && !on) location.reload();
        })
        .catch(() => { /* server unreachable — keep waiting */ });
    }, 15000);
  }

  function loadSiteSettings() {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : 0;
    return fetch("/api/settings", {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) { try { applySiteSettings(data); } catch { /* keep defaults */ } } })
      .catch(() => { /* defaults stand */ })
      .finally(() => {
        clearTimeout(timer);
        if (site.enabledTabs[site.defaultTab]) state.tab = site.defaultTab;
      });
  }

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.4 5.3c0-.92.99-1.5 1.78-1.04l10.3 5.94a1.2 1.2 0 0 1 0 2.08l-10.3 5.94A1.2 1.2 0 0 1 8.4 17.2V5.3Z" fill="currentColor"/></svg>';
  const ICON_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" fill="currentColor"/></svg>';

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function monogram(title) {
    const words = String(title).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    const s = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0];
    return s.toUpperCase();
  }

  function fmtRuntime(min) {
    if (!min) return "";
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? `${h}h ${m}m` : `${m}m`;
  }

  // ---------------------------------------------------------------- continue watching
  // Kept in this browser's localStorage: newest first, one row per film, one per series (latest episode).
  const CW_KEY = "zekeispeak:continue";
  const CW_MAX = 12;

  function readCw() {
    try {
      const raw = JSON.parse(localStorage.getItem(CW_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((e) => e && (e.type === "movie" || e.type === "tv" || e.type === "anime") && Number.isFinite(Number(e.id)) && typeof e.title === "string" && e.title)
        .map((e) => ({
          type: e.type,
          id: Number(e.id),
          title: e.title.slice(0, 200),
          poster: typeof e.poster === "string" && e.poster ? e.poster : null,
          backdrop: typeof e.backdrop === "string" && e.backdrop ? e.backdrop : null,
          year: e.year === null || e.year === undefined || e.year === "" ? null : String(e.year).slice(0, 10),
          season: e.type === "tv" ? Math.max(1, Math.floor(Number(e.season) || 1)) : null,
          episode: e.type === "tv" || e.type === "anime" ? Math.max(1, Math.floor(Number(e.episode) || 1)) : null,
          audio: e.type === "anime" ? (e.audio === "dub" ? "dub" : "sub") : null,
          seconds: Math.max(0, Number(e.seconds) || 0),
          runtime: Number(e.runtime) > 0 ? Number(e.runtime) : null,
          duration: Number(e.duration) > 0 ? Number(e.duration) : null,
          updatedAt: Number(e.updatedAt) || 0,
        }))
        .slice(0, CW_MAX);
    } catch { return []; }
  }

  function writeCw(list) {
    try { localStorage.setItem(CW_KEY, JSON.stringify(list.slice(0, CW_MAX))); } catch { /* storage blocked */ }
  }

  function cwMeta(entry) {
    const s = Math.round(entry.seconds || 0);
    let watched = "just started";
    if (s >= 3600) watched = `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m in`;
    else if (s >= 60) watched = `${Math.floor(s / 60)} min in`;
    const kind = entry.type === "tv" ? "Series" : entry.type === "anime" ? "Anime" : "Film";
    return `${kind} · ${watched}`;
  }

  function cwBadge(entry) {
    if (entry.type === "tv") return `S${entry.season} · E${entry.episode}`;
    if (entry.type === "anime") return `Ep ${entry.episode} · ${entry.audio === "dub" ? "Dub" : "Sub"}`;
    return "Film";
  }

  function cwCardHtml(entry, i) {
    const art = entry.backdrop || entry.poster;
    const badge = cwBadge(entry);
    const pct = entry.duration && entry.seconds > 0
      ? Math.max(2, Math.min(100, Math.round((entry.seconds / entry.duration) * 100)))
      : null;
    const aria = entry.type === "tv"
      ? `Resume ${entry.title}, season ${entry.season}, episode ${entry.episode}`
      : entry.type === "anime"
        ? `Resume ${entry.title}, episode ${entry.episode}, ${entry.audio === "dub" ? "dubbed" : "subtitled"}`
        : `Resume ${entry.title}`;
    const bar = pct === null ? "" : `<span class="cw-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>`;
    return `<article class="cw-card" data-cw-type="${esc(entry.type)}" data-cw-id="${esc(entry.id)}" style="--i:${Math.min(i, 8)}">
      <button class="cw-main" type="button" data-cw="play" aria-label="${esc(aria + (pct !== null ? `, ${pct}% watched` : ""))}">
        <span class="cw-art">
          <span class="mono" aria-hidden="true">${esc(monogram(entry.title))}</span>
          ${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" />` : ""}
          <span class="cw-shade" aria-hidden="true"></span>
        </span>
        <span class="cw-badge">${esc(badge)}</span>
        <span class="cw-play" aria-hidden="true">${ICON_PLAY}</span>
        <span class="cw-info">
          <span class="cw-name">${esc(entry.title)}</span>
          <span class="cw-meta">${esc(cwMeta(entry))}</span>
        </span>
        ${bar}
      </button>
      <button class="cw-remove" type="button" data-cw="remove" aria-label="${esc(`Remove ${entry.title} from Continue watching`)}" title="Remove">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </article>`;
  }

  function renderContinue() {
    const list = readCw();
    const hide = !list.length || !!state.query;
    els.cw.hidden = hide;
    if (hide) {
      if (els.cwRail.childElementCount) els.cwRail.innerHTML = "";
      return;
    }
    els.cwRail.innerHTML = list.map(cwCardHtml).join("");
  }

  // Called once the relay accepted the path, so only titles that really opened are remembered.
  function rememberPlay(d, season, episode) {
    const list = readCw();
    const id = Number(d.id);
    const prev = list.find((e) => e.type === d.type && e.id === id) || null;
    const episodic = d.type === "tv" || d.type === "anime";
    const audio = d.type === "anime" ? (state.audio === "dub" ? "dub" : "sub") : null;
    const sameEp = !!prev && (
      !episodic ||
      (d.type === "tv" ? prev.season === season : (prev.audio || "sub") === audio) && prev.episode === episode
    );
    const runtime = Number(d.runtime) > 0 ? Number(d.runtime) : (prev ? prev.runtime : null);
    const entry = {
      type: d.type,
      id,
      title: d.title || (prev && prev.title) || "Untitled",
      poster: d.poster || (prev && prev.poster) || null,
      backdrop: d.backdrop || (prev && prev.backdrop) || null,
      year: d.year ?? (prev && prev.year) ?? null,
      season: d.type === "tv" ? season : null,
      episode: episodic ? episode : null,
      audio,
      seconds: sameEp && prev ? prev.seconds : 0,
      duration: runtime ? runtime * 60 : (prev ? prev.duration : null),
      runtime: runtime || null,
      updatedAt: Date.now(),
    };
    writeCw([entry, ...list.filter((e) => !(e.type === d.type && e.id === id))]);
    renderContinue();
  }

  // Items opened straight from the hero have no details yet: fetch runtime once so the bar can fill.
  const runtimeTried = new Set();
  async function fillRuntime(type, id) {
    const entry = readCw().find((e) => e.type === type && e.id === id);
    if (!entry || entry.duration) return;
    const key = `${type}:${id}`;
    if (runtimeTried.has(key)) return;
    runtimeTried.add(key);
    try {
      const data = await api({ feed: "details", type, id });
      const item = data.item || {};
      const next = readCw();
      const e = next.find((x) => x.type === type && x.id === id);
      if (!e) return;
      if (item.poster && !e.poster) e.poster = item.poster;
      if (item.backdrop && !e.backdrop) e.backdrop = item.backdrop;
      if (item.year && !e.year) e.year = String(item.year);
      const runtime = Number(item.runtime) || 0;
      if (runtime > 0 && !e.duration) {
        e.runtime = runtime;
        e.duration = runtime * 60;
        if (e.seconds > e.duration) e.seconds = e.duration;
      }
      writeCw(next);
      renderContinue();
    } catch { runtimeTried.delete(key); }
  }

  // Watch time counts only while the player overlay is open and the tab is visible.
  let activePlay = null;
  let playTick = 0;
  let playLast = 0;

  function addWatchTime(type, id, delta) {
    const list = readCw();
    const entry = list.find((e) => e.type === type && e.id === id);
    if (!entry || !(delta > 0)) return;
    let s = (entry.seconds || 0) + delta;
    if (entry.duration) s = Math.min(s, entry.duration);
    entry.seconds = Math.round(Math.min(s, 24 * 3600) * 10) / 10;
    entry.updatedAt = Date.now();
    writeCw(list);
  }

  function flushPlay(force = false) {
    const now = performance.now();
    const delta = (now - playLast) / 1000;
    playLast = now;
    if (!activePlay || !(delta > 0) || delta > 20) return;
    if (document.hidden && !force) return;
    addWatchTime(activePlay.type, activePlay.id, delta);
  }

  function stopTracking() {
    if (!activePlay) return;
    flushPlay(true);
    clearInterval(playTick);
    activePlay = null;
    renderContinue();
  }

  function startTracking(type, id) {
    stopTracking();
    activePlay = { type, id };
    playLast = performance.now();
    playTick = setInterval(() => flushPlay(false), 5000);
  }

  function resumeEntry(entry) {
    if (state.offline) {
      showToast("Playback needs the live catalog — try again in a moment.");
      return;
    }
    if (entry.type === "tv") {
      state.season = entry.season || 1;
      state.episode = entry.episode || 1;
    }
    if (entry.type === "anime") {
      state.episode = entry.episode || 1;
      state.audio = entry.audio === "dub" ? "dub" : "sub";
    }
    openPlayer({
      type: entry.type,
      id: entry.id,
      title: entry.title,
      poster: entry.poster,
      backdrop: entry.backdrop,
      year: entry.year,
    });
  }

  function removeCw(type, id, index) {
    writeCw(readCw().filter((e) => !(e.type === type && e.id === id)));
    renderContinue();
    const cards = els.cwRail.querySelectorAll(".cw-card");
    if (cards.length) cards[Math.min(Math.max(index, 0), cards.length - 1)].querySelector(".cw-main")?.focus({ preventScroll: true });
  }

  function clearCw() {
    writeCw([]);
    renderContinue();
    showToast("Continue watching cleared.");
  }

  // ---------------------------------------------------------------- network
  async function api(params) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") q.set(k, v);
    }
    const r = await fetch(`${CATALOG}?${q.toString()}`, { headers: { accept: "application/json" }, cache: "no-store" });
    if (!r.ok) {
      if (r.status === 503) {
        let data = null;
        try { data = await r.json(); } catch { /* not a maintenance body */ }
        if (data && data.error === "maintenance") {
          site.maintenance.enabled = true;
          if (data.message) site.maintenance.message = String(data.message).trim().slice(0, 280);
          showMaintenance();
          throw new Error("maintenance");
        }
      }
      throw new Error("catalog " + r.status);
    }
    return r.json();
  }

  // Category + country menus for Live TV. One request, then cached for the session.
  async function ensureLiveMeta() {
    if (state.liveMeta || state.liveMetaLoading || state.liveMetaTried) return;
    state.liveMetaTried = true;
    state.liveMetaLoading = true;
    try {
      const data = await api({ feed: "live_meta" });
      state.liveMeta = { categories: data.categories || [], countries: data.countries || [] };
      els.liveCategory.innerHTML =
        '<option value="">All categories</option>' +
        state.liveMeta.categories.map((c) => `<option value="${esc(c.name)}">${esc(c.name)} (${c.channels})</option>`).join("");
      els.liveCountry.innerHTML =
        '<option value="">All countries</option>' +
        state.liveMeta.countries
          .slice()
          .sort((a, b) => String(a.name).localeCompare(String(b.name)))
          .map((c) => `<option value="${esc(c.code)}">${esc(`${c.flag ? c.flag + " " : ""}${c.name}`)} (${c.channels})</option>`)
          .join("");
      els.liveCategory.value = state.live.category;
      els.liveCountry.value = state.live.country;
    } catch {
      // leave the "All" defaults in place; the channel list still loads without them
    } finally {
      state.liveMetaLoading = false;
    }
  }

  let loadToken = 0;

  async function load(reset) {
    if (!reset && state.loading) return;
    const token = ++loadToken;
    state.loading = true;
    if (state.tab === "live") ensureLiveMeta();

    if (reset) {
      state.page = 0;
      state.items = [];
      els.empty.hidden = true;
      els.moreBtn.hidden = true;
      renderSkeletons();
    }

    const tab = TABS[state.tab];
    let params;
    if (state.tab === "live") {
      params = {
        feed: "live",
        q: state.query || state.live.q,
        category: state.live.category,
        country: state.live.country,
        status: state.live.status,
        sort: state.live.sort,
        per_page: 24,
      };
    } else if (state.query) {
      params = { feed: "search", type: state.tab === "anime" ? "anime" : "all", q: state.query };
    } else if (state.tab === "anime") {
      params = { feed: "anime", category: state.animeCat };
    } else {
      params = { ...tab.params };
    }
    params.page = state.page + 1;

    try {
      const data = await api(params);
      if (token !== loadToken) return;
      state.offline = false;
      const items = (data.items || []).map((x) => ({ ...x, key: x.key || `${x.type}:${x.id}` }));
      state.items = reset ? items : state.items.concat(items);
      state.page = Number(data.page || params.page);
      state.totalPages = state.tab === "live" ? Number(data.pages || 1) : Number(data.total_pages || 1);
      state.liveTotal = state.tab === "live" ? Number(data.total || items.length) : 0;
      if (reset && !state.query && state.tab !== "live") setFeatured(state.items);
    } catch (err) {
      if (token !== loadToken) return;
      if (site.maintenance.enabled || (err && err.message === "maintenance")) return;
      if (reset) {
        // The built-in film list only stands in for the TMDB shelves; anime and live say so plainly.
        if (state.tab === "anime" || state.tab === "live") {
          state.items = [];
          state.page = 1;
          state.totalPages = 1;
          state.liveTotal = 0;
          showToast(state.tab === "live" ? "Live channels couldn’t be loaded. Try again in a moment." : "Anime couldn’t be loaded. Try again in a moment.");
        } else {
          state.offline = true;
          state.items = FALLBACK_ITEMS.map((x) => ({ ...x }));
          state.page = 1;
          state.totalPages = 1;
          if (state.tab === "trending" || !state.featured.length) setFeatured(state.items);
          showToast("Live catalog unavailable — showing the built-in list.");
        }
      } else {
        showToast("Couldn't load that page. Try again in a moment.");
      }
    } finally {
      if (token === loadToken) {
        state.loading = false;
        if (site.maintenance.enabled) {
          showMaintenance();
          return;
        }
        render();
        finishBoot();
      }
    }
  }

  // ---------------------------------------------------------------- rendering
  const KIND_LABEL = { movie: "Film", tv: "Series", anime: "Anime", live: "Live channel" };
  const typeLabel = (t) => KIND_LABEL[t] || "Film";

  function renderSkeletons(n = 18) {
    const live = state.tab === "live";
    els.grid.classList.toggle("is-live", live);
    els.grid.innerHTML = Array.from({ length: n }, () =>
      `<div class="skel card${live ? " live-card" : ""}" aria-hidden="true"><div class="card-poster"><span class="live-flag"></span></div><div class="sk-line"></div><div class="sk-line short"></div></div>`
    ).join("");
  }

  function cardHtml(item, i) {
    const animeFilm = item.type === "anime" && item.format === "MOVIE";
    const meta = [
      item.type === "anime" ? (animeFilm ? "Anime film" : typeLabel("anime")) : typeLabel(item.type),
      item.year || "—",
      (item.genres || [])[0],
    ].filter(Boolean);
    const rating = item.rating ? `<span class="card-score">${ICON_STAR}${Number(item.rating).toFixed(1)}</span>` : "";
    const kind = item.type === "anime"
      ? '<span class="card-type">Anime</span>'
      : item.type === "tv"
        ? '<span class="card-type">Series</span>'
        : "";
    const img = item.poster
      ? `<img src="${esc(item.poster)}" alt="" loading="lazy" decoding="async" />`
      : "";
    return `<button class="card" type="button" data-type="${esc(item.type)}" data-id="${esc(item.id)}" style="--i:${Math.min(i, 17)}" aria-label="${esc(`${item.title} — open details`)}">
      <span class="card-poster">
        <span class="mono">${esc(monogram(item.title))}</span>
        ${img}
        ${rating}
        ${kind}
        <span class="card-play">${ICON_PLAY}</span>
      </span>
      <span class="card-title">${esc(item.title)}</span>
      <span class="card-meta">${esc(meta.join(" · "))}</span>
    </button>`;
  }

  const LIVE_TILES = [
    ["#2f2148", "#140e20"],
    ["#1f2a4d", "#0b1020"],
    ["#452336", "#190b14"],
    ["#163a33", "#081411"],
    ["#3d3014", "#150f06"],
    ["#293462", "#0e1124"],
  ];

  function liveStatusLabel(status) {
    return status === "online" ? "Online" : status === "unknown" ? "Unchecked" : "Offline";
  }

  function liveCardHtml(ch, i) {
    const tile = LIVE_TILES[Number(String(ch.id).slice(-4)) % LIVE_TILES.length];
    const status = liveStatusLabel(ch.status);
    const meta = [ch.countryName || ch.country, ch.category].filter(Boolean).join(" · ");
    const aria = `${ch.title}, ${status}${meta ? ", " + meta : ""} — open channel`;
    return `<button class="card live-card" type="button" data-type="live" data-id="${esc(ch.id)}" style="--i:${Math.min(i, 17)}; --tile-a:${tile[0]}; --tile-b:${tile[1]}" aria-label="${esc(aria)}">
      <span class="card-poster live-tile">
        <span class="live-flag" aria-hidden="true">${esc(ch.flag || "📺")}</span>
        <span class="live-status is-${esc(ch.status)}">${esc(status)}</span>
        <span class="card-play">${ICON_PLAY}</span>
      </span>
      <span class="card-title">${esc(ch.title)}</span>
      <span class="card-meta">${esc(meta || "Live channel")}</span>
    </button>`;
  }

  function render() {
    syncChrome();
    const live = state.tab === "live";
    els.grid.classList.toggle("is-live", live);

    if (!state.items.length) {
      els.grid.innerHTML = "";
      els.empty.hidden = false;
      els.moreBtn.hidden = true;
      if (live) {
        els.emptyTitle.textContent = "No channels match";
        els.emptySub.textContent = "Try a different name, category or country — or reset the filters.";
      } else if (state.query) {
        els.emptyTitle.textContent = `No matches for “${state.query}”`;
        els.emptySub.textContent = "Try a shorter title, or check the spelling.";
      } else {
        els.emptyTitle.textContent = "Nothing on this shelf yet";
        els.emptySub.textContent = "Try another shelf or search for a title.";
      }
      return;
    }

    els.empty.hidden = true;
    els.grid.innerHTML = live ? state.items.map(liveCardHtml).join("") : state.items.map(cardHtml).join("");
    const more = !state.offline && state.page < state.totalPages;
    els.moreBtn.hidden = !more;
    els.moreBtn.disabled = state.loading;
    els.moreBtn.textContent = state.loading ? "Loading…" : live ? "More channels" : "Load more";
  }

  function liveFiltersOn() {
    const l = state.live;
    return Boolean(l.q || l.category || l.country || l.status);
  }

  function syncChrome() {
    const tab = TABS[state.tab];
    const live = state.tab === "live";
    document.querySelectorAll(".nav-link, .tab").forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });

    // Anime category chips
    els.animeBar.hidden = !(state.tab === "anime" && !state.query);
    els.animeBar.querySelectorAll("[data-anime-cat]").forEach((b) => {
      const on = b.dataset.animeCat === state.animeCat;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });

    // The header search follows the shelf: channels on Live TV, anime on Anime.
    els.searchInput.placeholder = live ? "Search channels…" : state.tab === "anime" ? "Search anime…" : "Search titles…";
    els.searchInput.setAttribute("aria-label", live ? "Search live channels" : state.tab === "anime" ? "Search anime" : "Search movies and series");

    // Live TV filter bar — hidden while searching from another shelf
    els.liveBar.hidden = !live;
    if (live) {
      if (els.liveQuery.value !== state.live.q && document.activeElement !== els.liveQuery) els.liveQuery.value = state.live.q;
      els.liveCategory.value = state.live.category;
      els.liveCountry.value = state.live.country;
      els.liveStatus.value = state.live.status;
      els.liveReset.hidden = !liveFiltersOn();
    }

    const animeCat = ANIME_CATS[state.animeCat] || ANIME_CATS.trending;
    els.crumbNow.textContent = state.query ? "search" : state.tab;
    if (state.query) {
      els.shelfTitle.textContent = `Results for “${state.query}”`;
    } else if (state.tab === "anime") {
      els.shelfTitle.textContent = animeCat.label;
    } else {
      els.shelfTitle.textContent = tab.label;
    }

    if (state.offline) {
      els.shelfHint.textContent = "Showing the built-in list — live catalog offline";
    } else if (state.query) {
      els.shelfHint.textContent = live ? "Searching live channels" : state.tab === "anime" ? "Searching anime" : "Searching movies & series";
    } else if (live) {
      const total = state.liveTotal ? `${state.liveTotal.toLocaleString("en-US")} channel${state.liveTotal === 1 ? "" : "s"}` : "";
      els.shelfHint.textContent = liveFiltersOn()
        ? (total ? `${total} match these filters` : "Filtering channels")
        : (total ? `${total} · on air and unchecked` : tab.hint);
    } else if (state.tab === "anime") {
      els.shelfHint.textContent = animeCat.hint;
    } else {
      els.shelfHint.textContent = tab.hint;
    }

    document.title = state.query
      ? `“${state.query}” · ${site.siteName}`
      : `${state.tab === "anime" ? animeCat.label : tab.label} · ${site.siteName}`;
    renderContinue();
  }

  // ---------------------------------------------------------------- hero
  let heroTimer = 0;
  let heroSwapTimer = 0;

  function scheduleHero() {
    clearInterval(heroTimer);
    if (REDUCED || state.featured.length < 2) return;
    heroTimer = setInterval(() => {
      if (document.hidden || !els.sheet.hidden || !els.player.hidden || !els.welcome.hidden) return;
      // hold the slide while someone is reading or tabbing through the hero
      if (els.hero.matches(":hover") || els.hero.contains(document.activeElement)) return;
      state.heroIndex = (state.heroIndex + 1) % state.featured.length;
      paintHero(true);
    }, 9000);
  }

  function setFeatured(items) {
    // Pinned hero picks (from /admin) win; otherwise live channels stay out and art leads.
    const pinned = site.pinned.filter((m) => m.type !== "live");
    const eligible = pinned.length ? pinned : items.filter((m) => m.type !== "live");
    if (!eligible.length) return;
    const withArt = eligible.filter((m) => m.backdrop);
    state.featured = pinned.length ? eligible : (withArt.length ? withArt : eligible).slice(0, 5);
    state.heroIndex = 0;
    paintHero(false);
    scheduleHero();
  }

  function heroMetaHtml(m) {
    const bits = [];
    if (m.rating) bits.push(`<span class="score">★ ${Number(m.rating).toFixed(1)}</span>`);
    if (m.year) bits.push(`<span>${esc(m.year)}</span>`);
    bits.push(`<span class="kind">${typeLabel(m.type)}</span>`);
    (m.genres || []).slice(0, 3).forEach((g) => bits.push(`<span>${esc(g)}</span>`));
    return bits.join("");
  }

  function paintHero(animate = false) {
    const m = state.featured[state.heroIndex];
    if (!m) return;
    const copy = els.heroTitle.closest(".hero-copy");

    const apply = () => {
      els.heroArt.style.backgroundImage = m.backdrop ? `url("${m.backdrop.replace(/"/g, "%22")}")` : "none";
      els.heroEyebrow.textContent = site.pinned.length
        ? "Featured pick"
        : state.tab === "trending" ? "Trending this week" : state.tab === "anime" ? "Featured anime" : "Featured tonight";
      els.heroTitle.textContent = m.title;
      els.heroMeta.innerHTML = heroMetaHtml(m);
      els.heroOverview.textContent = m.overview || "No synopsis on file yet — press play and see for yourself.";
      els.heroDots.innerHTML = state.featured.map((f, i) =>
        `<button class="hero-dot${i === state.heroIndex ? " is-on" : ""}" type="button" role="tab" aria-selected="${i === state.heroIndex}" aria-label="Feature ${i + 1}: ${esc(f.title)}" data-hero="${i}"></button>`
      ).join("");
      els.heroDots.hidden = state.featured.length < 2;
    };

    clearTimeout(heroSwapTimer);
    if (animate && copy) {
      els.heroArt.classList.add("is-swapping");
      copy.classList.add("is-swapping");
      heroSwapTimer = setTimeout(() => {
        apply();
        els.heroArt.classList.remove("is-swapping");
        copy.classList.remove("is-swapping");
      }, REDUCED ? 0 : 240);
    } else {
      apply();
    }
  }

  // ---------------------------------------------------------------- detail sheet
  function seasonList(d) {
    return (d.seasons || []).filter((s) => s.episodes > 0);
  }

  function playPath(d) {
    const id = encodeURIComponent(d.id);
    if (d.type === "tv") return `${PLAYER_BASE}/play/tv/${id}/${state.season}/${state.episode}`;
    if (d.type === "anime") return `${PLAYER_BASE}/play/anime/${id}/${state.episode || 1}?audio=${state.audio === "dub" ? "dub" : "sub"}`;
    if (d.type === "live") return `${PLAYER_BASE}/play/live/${id}?autoplay=true`;
    return `${PLAYER_BASE}/play/movie/${id}`;
  }

  function sheetMetaHtml(d) {
    const parts = [];
    if (d.type === "live") {
      if (d.countryName || d.country) parts.push(esc(`${d.flag ? d.flag + " " : ""}${d.countryName || d.country}`));
      if (d.category) parts.push(esc(d.category));
      if (d.height) parts.push(`${esc(d.height)}p`);
      parts.push(liveStatusLabel(d.status));
      return parts.join(" · ");
    }
    if (d.year) parts.push(esc(d.year));
    if (d.type === "tv") {
      const n = seasonList(d).filter((s) => s.season >= 1).length;
      if (n) parts.push(`${n} season${n === 1 ? "" : "s"}`);
    } else if (d.type === "anime") {
      if (d.format) parts.push(esc(d.format === "MOVIE" ? "Anime film" : d.format));
      if (d.episodes) parts.push(`${d.episodes} episode${d.episodes === 1 ? "" : "s"}`);
      if (d.status === "RELEASING") parts.push("Airing");
      else if (d.status === "FINISHED") parts.push("Finished");
    } else if (d.runtime) {
      parts.push(esc(fmtRuntime(d.runtime)));
    }
    if ((d.studios || []).length) parts.push(esc(d.studios[0]));
    if ((d.genres || []).length) parts.push(esc((d.genres || []).slice(0, 3).join(", ")));
    if (d.rating) parts.push(`<span class="score">★ ${Number(d.rating).toFixed(1)}</span>`);
    return parts.join(" · ");
  }

  function paintSheet() {
    const d = state.detail;
    if (!d) return;
    const isAnime = d.type === "anime";
    els.sheetHero.style.backgroundImage = d.backdrop ? `url("${d.backdrop.replace(/"/g, "%22")}")` : "none";
    els.sheetPoster.innerHTML =
      `<span class="mono">${esc(monogram(d.title))}</span>` +
      (d.poster ? `<img src="${esc(d.poster)}" alt="" decoding="async" />` : "");
    els.sheetKind.textContent = typeLabel(d.type);
    els.sheetTitle.textContent = d.title;
    els.sheetMeta.innerHTML = sheetMetaHtml(d);
    const isLive = d.type === "live";
    els.sheet.classList.toggle("is-live", isLive);
    els.sheetOverview.hidden = isLive && !d.overview;
    els.sheetOverview.textContent = d.overview || (isLive ? "" : "No synopsis yet.");

    const seasons = d.type === "tv" ? seasonList(d) : [];
    let showSeason = false;
    let showEpisode = false;
    if (seasons.length) {
      showSeason = true;
      showEpisode = true;
      els.seasonSel.innerHTML = seasons.map((s) =>
        `<option value="${s.season}">${esc(s.season === 0 ? "Specials" : (s.name || `Season ${s.season}`))}</option>`
      ).join("");
      if (!seasons.some((s) => s.season === state.season)) {
        const first = seasons.find((s) => s.season >= 1) || seasons[0];
        state.season = first.season;
        state.episode = 1;
      }
      els.seasonSel.value = String(state.season);
      paintEpisodes(seasons);
    } else if (isAnime) {
      showEpisode = true;
      const count = Math.max(1, Number(d.episodes) || 1);
      if (state.episode > count) state.episode = 1;
      els.episodeSel.innerHTML = Array.from({ length: count }, (_, i) =>
        `<option value="${i + 1}">Episode ${i + 1}</option>`
      ).join("");
      els.episodeSel.value = String(state.episode);
      els.audioSel.value = state.audio === "dub" ? "dub" : "sub";
    }
    els.seasonWrap.hidden = !showSeason;
    els.episodeWrap.hidden = !showEpisode;
    els.audioWrap.hidden = !isAnime;
    els.sheetControls.hidden = !(showSeason || showEpisode || isAnime);

    els.sheetWatch.disabled = state.offline && d.type !== "live";
  }

  function paintEpisodes(seasons) {
    const d = state.detail;
    const season = (seasons || seasonList(d)).find((s) => s.season === state.season);
    const count = Math.max(1, (season && season.episodes) || 1);
    if (state.episode > count) state.episode = 1;
    els.episodeSel.innerHTML = Array.from({ length: count }, (_, i) =>
      `<option value="${i + 1}">Episode ${i + 1}</option>`
    ).join("");
    els.episodeSel.value = String(state.episode);
  }

  async function openDetail(type, id) {
    const key = `${type}:${id}`;
    const seed = state.items.find((m) => m.key === key) || state.featured.find((m) => m.key === key);
    if (!seed) return;
    state.detail = { ...seed, seasons: seed.seasons || [] };
    state.season = 1;
    state.episode = 1;
    state.audio = "sub";
    paintSheet();
    openSheet();
    if (type === "live") return;

    try {
      const data = await api({ feed: "details", type, id });
      if (!state.detail || state.detail.key !== key) return;
      state.detail = { ...state.detail, ...(data.item || {}) };
      paintSheet();
    } catch {
      // keep the list-level data already painted
    }
  }

  let sheetOpener = null;

  function openSheet() {
    const active = document.activeElement;
    sheetOpener = active instanceof HTMLElement && active !== document.body ? active : null;
    els.sheet.hidden = false;
    document.body.classList.add("is-locked");
    const x = els.sheet.querySelector(".sheet-x");
    if (x) x.focus({ preventScroll: true });
  }

  function closeSheet() {
    if (els.sheet.hidden) return;
    els.sheet.hidden = true;
    state.detail = null;
    if (els.player.hidden) document.body.classList.remove("is-locked");
    if (sheetOpener && document.contains(sheetOpener)) sheetOpener.focus({ preventScroll: true });
    sheetOpener = null;
  }

  // ---------------------------------------------------------------- player
  let playerToken = 0;
  let playerOpener = null;
  let wakeLock = null;

  async function holdScreen() {
    try {
      if (els.player.hidden || document.hidden || !navigator.wakeLock) return;
      if (!wakeLock) wakeLock = await navigator.wakeLock.request("screen");
    } catch { /* unsupported or denied — playback still works */ }
  }

  function dropScreen() {
    try { if (wakeLock) wakeLock.release(); } catch { /* already gone */ }
    wakeLock = null;
  }

  function playerTitleFor(d) {
    if (d.type === "tv") return `${d.title} · S${state.season} E${state.episode}`;
    if (d.type === "anime") return `${d.title} · Ep ${state.episode || 1} · ${state.audio === "dub" ? "Dub" : "Sub"}`;
    return d.title;
  }

  async function openPlayer(d) {
    if (state.offline && d.type !== "live" && d.type !== "anime") {
      showToast("Playback needs the live catalog — try again in a moment.");
      return;
    }
    const type = d.type;
    const isLive = type === "live";
    const id = isLive ? String(d.id) : Number(d.id);
    const season = type === "tv" ? state.season : null;
    const episode = type === "tv" ? state.episode : type === "anime" ? (state.episode || 1) : null;
    const path = playPath(d);
    const label = playerTitleFor(d);
    const token = ++playerToken;
    const active = document.activeElement;
    playerOpener = active instanceof HTMLElement && active !== document.body ? active : null;

    state.playerType = type;
    els.playerTitle.textContent = label;
    els.playerLive.hidden = !isLive;
    els.playerLive.classList.remove("is-behind");
    els.backToLive.hidden = true;
    els.playerOpen.href = path;
    els.playerSpin.classList.remove("is-off", "is-error");
    els.playerMsg.textContent = isLive ? "Tuning the channel…" : "Tuning the stream…";
    els.playerFrame.src = "about:blank";
    els.player.hidden = false;
    document.body.classList.add("is-locked");
    els.playerClose.focus({ preventScroll: true });
    holdScreen();

    try {
      const res = await fetch(path, {
        method: "HEAD",
        cache: "no-store",
        redirect: "follow",
        signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15000) : undefined,
      });
      if (token !== playerToken) return;
      if (!res.ok) {
        console.warn("[zekeispeak] player HEAD answered", res.status, path);
        throw Object.assign(new Error("player answered " + res.status), { status: res.status });
      }

      els.playerFrame.src = path;
      if (isLive) {
        stopTracking();
      } else {
        rememberPlay({ ...d, id }, season, episode);
        startTracking(type, id);
        fillRuntime(type, id);
      }
    } catch (err) {
      if (token !== playerToken) return;
      els.playerSpin.classList.add("is-error");
      const code = err && err.status ? err.status : "network";
      const msg = isLive
        ? "That channel couldn’t be opened right now — try another one."
        : err && err.status === 404
          ? "That title isn’t available right now — try another one."
          : "The player couldn’t be reached. Check your connection and try again.";
      els.playerMsg.textContent = `The player didn’t start (${code}). ${msg}`;
    }
  }

  function playerCommand(name, args) {
    try {
      const win = els.playerFrame.contentWindow;
      if (win && els.player.hidden === false) win.postMessage({ tako: 1, kind: "command", name, args: args || [] }, location.origin);
    } catch { /* frame not ready yet */ }
  }

  function closePlayer() {
    if (els.player.hidden) return;
    playerToken++;
    stopTracking();
    dropScreen();
    els.player.hidden = true;
    els.playerFrame.src = "about:blank";
    els.playerSpin.classList.remove("is-error");
    els.backToLive.hidden = true;
    els.playerLive.hidden = true;
    els.playerLive.classList.remove("is-behind");
    state.playerType = "";
    if (els.sheet.hidden) {
      document.body.classList.remove("is-locked");
      if (playerOpener && document.contains(playerOpener)) playerOpener.focus({ preventScroll: true });
      playerOpener = null;
    } else {
      const x = els.sheetWatch;
      if (x) x.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- ui glue
  function scrollToBrowse() {
    const top = els.hero ? els.hero.offsetHeight - (window.innerWidth > 900 ? 68 : 60) : 0;
    if (window.scrollY < top) els.browse.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
  }

  function setTab(tab) {
    if (!TABS[tab]) return;
    const same = state.tab === tab && !state.query;
    if (state.tab === "live" && tab !== "live") {
      state.live.q = "";
      els.liveQuery.value = "";
    }
    state.tab = tab;
    state.query = "";
    els.searchInput.value = "";
    els.searchClear.hidden = true;
    load(true);
    if (!same || !REDUCED) scrollToBrowse();
  }

  let debounce;
  function applyQuery(q) {
    if (q === state.query) return;
    state.query = q;
    if (state.tab === "live") {
      state.live.q = q;
      els.liveQuery.value = q;
    }
    load(true);
  }

  function initSearch() {
    els.searchInput.addEventListener("input", () => {
      els.searchClear.hidden = !els.searchInput.value;
      clearTimeout(debounce);
      debounce = setTimeout(() => applyQuery(els.searchInput.value.trim()), 380);
    });
    els.searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      clearTimeout(debounce);
      applyQuery(els.searchInput.value.trim());
    });
    els.searchClear.addEventListener("click", () => {
      els.searchInput.value = "";
      els.searchClear.hidden = true;
      clearTimeout(debounce);
      applyQuery("");
      els.searchInput.focus();
    });
  }

  let toastTimer;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove("is-on"), 3600);
  }

  let bootTimer = setTimeout(finishBoot, 6500);
  function finishBoot() {
    if (state.booted) return;
    state.booted = true;
    clearTimeout(bootTimer);
    els.boot.classList.add("is-off");
    setTimeout(() => { els.boot.hidden = true; }, 520);
    maybeWelcome();
  }

  // ---------------------------------------------------------------- welcome
  const WELCOME_KEY = "zekeispeak:welcome-seen";
  let welcomeTimer = 0;

  function showWelcome() {
    if (!els.welcome || !els.player.hidden || !els.sheet.hidden) return;
    els.welcome.hidden = false;
    document.body.classList.add("is-locked");
    requestAnimationFrame(() => {
      els.welcome.classList.add("is-on");
      setTimeout(() => els.welcomeOk.focus({ preventScroll: true }), REDUCED ? 0 : 180);
    });
  }

  function closeWelcome() {
    if (!els.welcome || els.welcome.hidden || !els.welcome.classList.contains("is-on")) return;
    els.welcome.classList.remove("is-on");
    try { localStorage.setItem(WELCOME_KEY, "1"); } catch { /* storage blocked */ }
    setTimeout(() => {
      els.welcome.hidden = true;
      if (els.sheet.hidden && els.player.hidden) document.body.classList.remove("is-locked");
    }, REDUCED ? 0 : 260);
  }

  function maybeWelcome() {
    let seen = false;
    try { seen = localStorage.getItem(WELCOME_KEY) === "1"; } catch { /* storage blocked */ }
    const force = new URLSearchParams(location.search).has("welcome");
    if (!force && (seen || !site.welcome.enabled)) return;
    clearTimeout(welcomeTimer);
    welcomeTimer = setTimeout(showWelcome, 550);
  }

  // poster load failures fall back to the monogram underneath
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.closest(".card-poster, .sheet-poster, .cw-art")) t.remove();
  }, true);

  function bind() {
    document.querySelectorAll("[data-tab]").forEach((b) => {
      b.addEventListener("click", () => setTab(b.dataset.tab));
    });

    els.grid.addEventListener("click", (e) => {
      const card = e.target.closest(".card");
      if (!card) return;
      // Channel ids are longer than a JS number can hold — keep them as text.
      openDetail(card.dataset.type, card.dataset.type === "live" ? card.dataset.id : Number(card.dataset.id));
    });

    els.animeBar.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-anime-cat]");
      if (!chip || chip.dataset.animeCat === state.animeCat) return;
      state.animeCat = chip.dataset.animeCat;
      load(true);
      scrollToBrowse();
    });

    let liveDebounce = 0;
    function readLiveFilters() {
      state.live.q = els.liveQuery.value.trim();
      state.live.category = els.liveCategory.value;
      state.live.country = els.liveCountry.value;
      state.live.status = els.liveStatus.value;
      if (state.tab === "live") {
        state.query = state.live.q;
        els.searchInput.value = state.live.q;
        els.searchClear.hidden = !state.live.q;
      }
    }
    const onLiveType = () => {
      readLiveFilters();
      clearTimeout(liveDebounce);
      liveDebounce = setTimeout(() => { if (state.tab === "live") load(true); }, 360);
    };
    const onLivePick = () => {
      readLiveFilters();
      clearTimeout(liveDebounce);
      if (state.tab === "live") load(true);
    };
    els.liveQuery.addEventListener("input", onLiveType);
    [els.liveCategory, els.liveCountry, els.liveStatus].forEach((s) => s.addEventListener("change", onLivePick));
    els.liveReset.addEventListener("click", () => {
      state.live = { q: "", category: "", country: "", status: "", sort: "name" };
      els.liveQuery.value = "";
      els.liveCategory.value = "";
      els.liveCountry.value = "";
      els.liveStatus.value = "";
      state.query = "";
      els.searchInput.value = "";
      els.searchClear.hidden = true;
      if (state.tab === "live") load(true);
      els.liveQuery.focus({ preventScroll: true });
    });
    els.backToLive.addEventListener("click", () => {
      playerCommand("live", []);
      els.backToLive.hidden = true;
      els.playerLive.classList.remove("is-behind");
    });

    els.heroDots.addEventListener("click", (e) => {
      const dot = e.target.closest("[data-hero]");
      if (!dot) return;
      const next = Number(dot.dataset.hero) || 0;
      if (next === state.heroIndex) return;
      state.heroIndex = next;
      paintHero(true);
      scheduleHero();
    });

    els.heroWatch.addEventListener("click", () => {
      const m = state.featured[state.heroIndex];
      if (!m) return;
      if (m.type !== "movie" || state.offline) openDetail(m.type, m.id);
      else openPlayer(m);
    });
    els.heroInfo.addEventListener("click", () => {
      const m = state.featured[state.heroIndex];
      if (m) openDetail(m.type, m.id);
    });

    els.seasonSel.addEventListener("change", () => {
      state.season = Number(els.seasonSel.value);
      state.episode = 1;
      if (state.detail) paintEpisodes();
    });
    els.episodeSel.addEventListener("change", () => {
      state.episode = Number(els.episodeSel.value);
    });
    els.audioSel.addEventListener("change", () => {
      state.audio = els.audioSel.value === "dub" ? "dub" : "sub";
    });
    els.sheetWatch.addEventListener("click", () => {
      if (state.detail) openPlayer(state.detail);
    });

    // Live player events come back through Tako's postMessage bridge.
    window.addEventListener("message", (event) => {
      if (event.source !== els.playerFrame.contentWindow) return;
      const msg = event.data;
      if (!msg || msg.tako !== 1 || msg.kind !== "event") return;
      if (state.playerType !== "live") return;
      if (msg.name === "progress" && msg.data) {
        const behind = Boolean(msg.data.live) && Number(msg.data.behind) > 0;
        els.backToLive.hidden = !behind;
        els.playerLive.classList.toggle("is-behind", behind);
      } else if (msg.name === "error") {
        showToast("That channel seems to be off the air — try another one.");
      }
    });

    els.welcomeOk.addEventListener("click", closeWelcome);
    els.welcome.querySelectorAll("[data-welcome-close]").forEach((b) => b.addEventListener("click", closeWelcome));

    if (els.announceClose) els.announceClose.addEventListener("click", () => {
      try { localStorage.setItem(ANNOUNCE_KEY, site.announcement); } catch { /* storage blocked */ }
      els.announce.hidden = true;
    });

    els.sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeSheet));
    els.moreBtn.addEventListener("click", () => load(false));

    els.playerClose.addEventListener("click", closePlayer);
    els.playerFrame.addEventListener("load", () => {
      const src = els.playerFrame.getAttribute("src") || "";
      if (!src || src === "about:blank") return;
      els.playerSpin.classList.add("is-off");
    });

    document.addEventListener("keydown", (e) => {
      const welcomeUp = els.welcome && !els.welcome.hidden;
      if (welcomeUp && e.key === "Tab") {
        // keep focus on the welcome card's own controls while it is open
        const stops = [els.welcomeOk, ...els.welcome.querySelectorAll("button")].filter((b, i, a) => b && a.indexOf(b) === i);
        const first = stops[0], last = stops[stops.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key !== "Escape") return;
      if (welcomeUp) closeWelcome();
      else if (!els.player.hidden) closePlayer();
      else if (!els.sheet.hidden) closeSheet();
      else if (els.searchInput.value) {
        els.searchInput.value = "";
        els.searchClear.hidden = true;
        applyQuery("");
      }
    });

    window.addEventListener("scroll", () => {
      els.top.classList.toggle("is-stuck", window.scrollY > 12);
    }, { passive: true });

    els.cwRail.addEventListener("click", (e) => {
      const card = e.target.closest(".cw-card");
      if (!card) return;
      const type = card.dataset.cwType, id = Number(card.dataset.cwId);
      const list = readCw();
      const index = list.findIndex((x) => x.type === type && x.id === id);
      if (e.target.closest("[data-cw='remove']")) {
        removeCw(type, id, index);
        return;
      }
      if (!e.target.closest("[data-cw='play']")) return;
      const entry = list[index];
      if (entry) resumeEntry(entry);
    });
    els.cwClear.addEventListener("click", clearCw);

    // Watch time: pause when the tab hides, resume when it's back; final write on close/unload.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flushPlay(true);
      else { playLast = performance.now(); holdScreen(); }
    });
    window.addEventListener("pagehide", () => flushPlay(true));
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) renderContinue();
    });

    initSearch();
  }

  renderContinue();
  bind();
  loadSiteSettings().then(() => {
    if (site.maintenance.enabled) { showMaintenance(); return; }
    load(true);
  });
})();
