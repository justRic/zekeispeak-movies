// zekeispeak — catalog + Tako player front end (browser, no build step)
(() => {
  "use strict";

  const CFG = Object.assign({ playerBase: "/stream", catalogEndpoint: "/api/catalog" }, window.ZEKE_CONFIG || {});
  const PLAYER_BASE = String(CFG.playerBase || "/stream").replace(/\/+$/, "");
  const CATALOG = CFG.catalogEndpoint || "/api/catalog";
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    booted: false,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    boot: $("boot"), top: $("top"), grid: $("grid"), browse: $("browse"),
    empty: $("empty"), emptyTitle: $("emptyTitle"), emptySub: $("emptySub"), moreBtn: $("moreBtn"),
    shelfTitle: $("shelfTitle"), shelfHint: $("shelfHint"), crumbNow: $("crumbNow"),
    hero: $("hero"), heroArt: $("heroArt"), heroEyebrow: $("heroEyebrow"), heroTitle: $("heroTitle"),
    heroMeta: $("heroMeta"), heroOverview: $("heroOverview"), heroWatch: $("heroWatch"),
    heroInfo: $("heroInfo"), heroDots: $("heroDots"),
    sheet: $("sheet"), sheetHero: $("sheetHero"), sheetPoster: $("sheetPoster"), sheetKind: $("sheetKind"),
    sheetTitle: $("sheetTitle"), sheetMeta: $("sheetMeta"), sheetOverview: $("sheetOverview"),
    sheetControls: $("sheetControls"), seasonSel: $("seasonSel"), episodeSel: $("episodeSel"),
    sheetWatch: $("sheetWatch"),
    player: $("player"), playerTitle: $("playerTitle"),
    playerSpin: $("playerSpin"), playerMsg: $("playerMsg"), playerFrame: $("playerFrame"),
    playerOpen: $("playerOpen"), playerClose: $("playerClose"),
    welcome: $("welcome"), welcomeOk: $("welcomeOk"),
    toast: $("toast"),
    searchForm: $("searchForm"), searchInput: $("searchInput"), searchClear: $("searchClear"),
  };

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

  // ---------------------------------------------------------------- network
  async function api(params) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") q.set(k, v);
    }
    const r = await fetch(`${CATALOG}?${q.toString()}`, { headers: { accept: "application/json" }, cache: "no-store" });
    if (!r.ok) throw new Error("catalog " + r.status);
    return r.json();
  }

  let loadToken = 0;

  async function load(reset) {
    if (!reset && state.loading) return;
    const token = ++loadToken;
    state.loading = true;

    if (reset) {
      state.page = 0;
      state.items = [];
      els.empty.hidden = true;
      els.moreBtn.hidden = true;
      renderSkeletons();
    }

    const tab = TABS[state.tab];
    const params = state.query ? { feed: "search", q: state.query } : { ...tab.params };
    params.page = state.page + 1;

    try {
      const data = await api(params);
      if (token !== loadToken) return;
      state.offline = false;
      const items = (data.items || []).map((x) => ({ ...x, key: x.key || `${x.type}:${x.id}` }));
      state.items = reset ? items : state.items.concat(items);
      state.page = Number(data.page || params.page);
      state.totalPages = Number(data.total_pages || 1);
      if (reset && (state.tab === "trending" || !state.featured.length)) setFeatured(state.items);
    } catch (err) {
      if (token !== loadToken) return;
      if (reset) {
        state.offline = true;
        state.items = FALLBACK_ITEMS.map((x) => ({ ...x }));
        state.page = 1;
        state.totalPages = 1;
        if (state.tab === "trending" || !state.featured.length) setFeatured(state.items);
        showToast("Live catalog unavailable — showing the built-in list.");
      } else {
        showToast("Couldn't load that page. Try again in a moment.");
      }
    } finally {
      if (token === loadToken) {
        state.loading = false;
        render();
        finishBoot();
      }
    }
  }

  // ---------------------------------------------------------------- rendering
  function renderSkeletons(n = 18) {
    els.grid.innerHTML = Array.from({ length: n }, () =>
      '<div class="skel card" aria-hidden="true"><div class="card-poster"></div><div class="sk-line"></div><div class="sk-line short"></div></div>'
    ).join("");
  }

  function cardHtml(item, i) {
    const meta = [item.year || "—", item.type === "tv" ? "Series" : "Film", (item.genres || [])[0]].filter(Boolean);
    const rating = item.rating ? `<span class="card-score">${ICON_STAR}${Number(item.rating).toFixed(1)}</span>` : "";
    const kind = item.type === "tv" ? '<span class="card-type">Series</span>' : "";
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

  function render() {
    syncChrome();

    if (!state.items.length) {
      els.grid.innerHTML = "";
      els.empty.hidden = false;
      els.moreBtn.hidden = true;
      if (state.query) {
        els.emptyTitle.textContent = `No matches for “${state.query}”`;
        els.emptySub.textContent = "Try a shorter title, or check the spelling.";
      } else {
        els.emptyTitle.textContent = "Nothing on this shelf yet";
        els.emptySub.textContent = "Try another shelf or search for a title.";
      }
      return;
    }

    els.empty.hidden = true;
    els.grid.innerHTML = state.items.map(cardHtml).join("");
    const more = !state.offline && state.page < state.totalPages;
    els.moreBtn.hidden = !more;
    els.moreBtn.disabled = state.loading;
    els.moreBtn.textContent = state.loading ? "Loading…" : "Load more";
  }

  function syncChrome() {
    const tab = TABS[state.tab];
    document.querySelectorAll(".nav-link, .tab").forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    els.crumbNow.textContent = state.query ? "search" : state.tab;
    if (state.query) {
      els.shelfTitle.textContent = `Results for “${state.query}”`;
    } else {
      els.shelfTitle.textContent = tab.label;
    }
    els.shelfHint.textContent = state.offline
      ? "Showing the built-in list — live catalog offline"
      : state.query
        ? "Searching movies & series"
        : tab.hint;
    document.title = state.query
      ? `“${state.query}” · zekeispeak`
      : `${tab.label} · zekeispeak`;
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
    const withArt = items.filter((m) => m.backdrop);
    state.featured = (withArt.length ? withArt : items).slice(0, 5);
    state.heroIndex = 0;
    paintHero(false);
    scheduleHero();
  }

  function heroMetaHtml(m) {
    const bits = [];
    if (m.rating) bits.push(`<span class="score">★ ${Number(m.rating).toFixed(1)}</span>`);
    if (m.year) bits.push(`<span>${esc(m.year)}</span>`);
    bits.push(`<span class="kind">${m.type === "tv" ? "Series" : "Film"}</span>`);
    (m.genres || []).slice(0, 3).forEach((g) => bits.push(`<span>${esc(g)}</span>`));
    return bits.join("");
  }

  function paintHero(animate = false) {
    const m = state.featured[state.heroIndex];
    if (!m) return;
    const copy = els.heroTitle.closest(".hero-copy");

    const apply = () => {
      els.heroArt.style.backgroundImage = m.backdrop ? `url("${m.backdrop.replace(/"/g, "%22")}")` : "none";
      els.heroEyebrow.textContent = state.tab === "trending" ? "Trending this week" : "Featured tonight";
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
    return d.type === "tv"
      ? `${PLAYER_BASE}/play/tv/${encodeURIComponent(d.id)}/${state.season}/${state.episode}`
      : `${PLAYER_BASE}/play/movie/${encodeURIComponent(d.id)}`;
  }

  function sheetMetaHtml(d) {
    const parts = [];
    if (d.year) parts.push(esc(d.year));
    if (d.type === "tv") {
      const n = seasonList(d).filter((s) => s.season >= 1).length;
      if (n) parts.push(`${n} season${n === 1 ? "" : "s"}`);
    } else if (d.runtime) {
      parts.push(esc(fmtRuntime(d.runtime)));
    }
    if ((d.genres || []).length) parts.push(esc((d.genres || []).slice(0, 3).join(", ")));
    if (d.rating) parts.push(`<span class="score">★ ${Number(d.rating).toFixed(1)}</span>`);
    return parts.join(" · ");
  }

  function paintSheet() {
    const d = state.detail;
    if (!d) return;
    els.sheetHero.style.backgroundImage = d.backdrop ? `url("${d.backdrop.replace(/"/g, "%22")}")` : "none";
    els.sheetPoster.innerHTML =
      `<span class="mono">${esc(monogram(d.title))}</span>` +
      (d.poster ? `<img src="${esc(d.poster)}" alt="" decoding="async" />` : "");
    els.sheetKind.textContent = d.type === "tv" ? "Series" : "Film";
    els.sheetTitle.textContent = d.title;
    els.sheetMeta.innerHTML = sheetMetaHtml(d);
    els.sheetOverview.textContent = d.overview || "No synopsis yet.";

    const seasons = d.type === "tv" ? seasonList(d) : [];
    if (seasons.length) {
      els.sheetControls.hidden = false;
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
    } else {
      els.sheetControls.hidden = true;
    }

    els.sheetWatch.disabled = state.offline;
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
    paintSheet();
    openSheet();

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

  async function openPlayer(d) {
    if (state.offline) {
      showToast("Playback needs the live catalog — try again in a moment.");
      return;
    }
    const path = playPath(d);
    const label = d.type === "tv" ? `${d.title} · S${state.season} E${state.episode}` : d.title;
    const token = ++playerToken;

    els.playerTitle.textContent = label;
    els.playerOpen.href = path;
    els.playerSpin.classList.remove("is-off", "is-error");
    els.playerMsg.textContent = "Tuning the stream…";
    els.playerFrame.src = "about:blank";
    els.player.hidden = false;
    document.body.classList.add("is-locked");
    els.playerClose.focus({ preventScroll: true });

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
    } catch (err) {
      if (token !== playerToken) return;
      els.playerSpin.classList.add("is-error");
      const code = err && err.status ? err.status : "network";
      const msg = err && err.status === 404
        ? "That title isn’t available right now — try another one."
        : "The player couldn’t be reached. Check your connection and try again.";
      els.playerMsg.textContent = `The player didn’t start (${code}). ${msg}`;
    }
  }

  function closePlayer() {
    if (els.player.hidden) return;
    playerToken++;
    els.player.hidden = true;
    els.playerFrame.src = "about:blank";
    els.playerSpin.classList.remove("is-error");
    if (els.sheet.hidden) document.body.classList.remove("is-locked");
    else {
      const x = els.sheetWatch;
      if (x) x.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- ui glue
  function setTab(tab) {
    if (!TABS[tab]) return;
    const same = state.tab === tab && !state.query;
    state.tab = tab;
    state.query = "";
    els.searchInput.value = "";
    els.searchClear.hidden = true;
    load(true);
    if (!same || !REDUCED) {
      const top = els.hero ? els.hero.offsetHeight - (window.innerWidth > 900 ? 68 : 60) : 0;
      if (window.scrollY < top) els.browse.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
    }
  }

  let debounce;
  function applyQuery(q) {
    if (q === state.query) return;
    state.query = q;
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
    if (seen && !force) return;
    clearTimeout(welcomeTimer);
    welcomeTimer = setTimeout(showWelcome, 550);
  }

  // poster load failures fall back to the monogram underneath
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.closest(".card-poster, .sheet-poster")) t.remove();
  }, true);

  function bind() {
    document.querySelectorAll("[data-tab]").forEach((b) => {
      b.addEventListener("click", () => setTab(b.dataset.tab));
    });

    els.grid.addEventListener("click", (e) => {
      const card = e.target.closest(".card");
      if (!card) return;
      openDetail(card.dataset.type, Number(card.dataset.id));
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
      if (m.type === "tv" || state.offline) openDetail(m.type, m.id);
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
    els.sheetWatch.addEventListener("click", () => {
      if (state.detail) openPlayer(state.detail);
    });

    els.welcomeOk.addEventListener("click", closeWelcome);
    els.welcome.querySelectorAll("[data-welcome-close]").forEach((b) => b.addEventListener("click", closeWelcome));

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

    initSearch();
  }

  bind();
  load(true);
})();
