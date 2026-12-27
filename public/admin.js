// zekeispeak admin — file: public/admin.js (browser, no build step)
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const TAB_LABELS = { trending: "Trending", movies: "Movies", tv: "TV", top: "Top rated", anime: "Anime", live: "Live TV" };
  const TAB_IDS = Object.keys(TAB_LABELS);
  const KIND = { movie: "Film", tv: "Series", anime: "Anime" };
  const PIN_MAX = 5;
  const LOG_LEVELS = ["error", "warn", "info"];
  const DEFAULT_MAINT_MESSAGE = "We’re doing a bit of maintenance. Back in a few minutes.";

  const ICON_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  const state = {
    session: null,
    section: "overview",
    server: null,       // last saved settings
    pins: [],           // editable pinned list
    pinResults: [],
    writable: true,
    maintEnv: false,
    publicUrl: "",
    cache: [],
    logs: [],
    logLevel: "all",
    logTimer: 0,
    resetArmed: 0,
  };

  // ---------------------------------------------------------------- formatting
  const fmtInt = (n) => Number(n || 0).toLocaleString("en-US");
  const fmtBytes = (n) => {
    const v = Number(n) || 0;
    return v >= 1048576 ? `${(v / 1048576).toFixed(1)} MB` : `${Math.round(v / 1024)} KB`;
  };
  function fmtDuration(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
  }
  function fmtAge(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  }
  function fmtClock(t) {
    return new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function fmtWhen(t) {
    if (!t) return "Never (defaults)";
    return new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function monogram(title) {
    const words = String(title).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    const s = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0];
    return s.toUpperCase();
  }

  let toastTimer = 0;
  function toast(msg, kind = "ok") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast is-on${kind === "error" ? " is-error" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = "toast"; }, 3600);
  }

  // ---------------------------------------------------------------- api
  async function api(path, options = {}) {
    const method = options.method || "GET";
    const headers = { accept: "application/json", "x-zeke-admin": "1" };
    if (options.body) headers["content-type"] = "application/json";
    let res;
    try {
      res = await fetch(path, { method, headers, body: options.body, credentials: "same-origin", cache: "no-store" });
    } catch {
      return { ok: false, status: 0, data: { error: "network" } };
    }
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON answer */ }
    data = data && typeof data === "object" ? data : {};
    if (res.status === 401 && !$("shell").hidden) {
      state.session = { mode: "password", authed: false };
      showGate("password");
    }
    return { ok: res.ok, status: res.status, data };
  }

  // ---------------------------------------------------------------- gate
  function showGate(mode) {
    stopLogTimer();
    $("shell").hidden = true;
    $("gate").hidden = false;
    $("loginError").hidden = true;
    if (mode === "password") {
      $("gateTitle").textContent = "Admin locked";
      $("gateText").textContent = "Enter the admin password to continue.";
      $("loginForm").hidden = false;
      $("loginPassword").value = "";
      setTimeout(() => $("loginPassword").focus({ preventScroll: true }), 60);
    } else if (mode === "unconfigured") {
      $("gateTitle").textContent = "Admin locked on this host";
      $("gateText").textContent = "Set ADMIN_PASSWORD in the server environment to unlock admin here — on Vercel that is Project → Settings → Environment Variables, then redeploy. Locally, add it to .env. Without it, /admin only opens from localhost.";
      $("loginForm").hidden = true;
    } else {
      $("gateTitle").textContent = "Can’t reach the server";
      $("gateText").textContent = "The admin API didn’t answer. Check that server.mjs is running, then reload this page.";
      $("loginForm").hidden = true;
    }
  }

  function showLoginError(msg) {
    const el = $("loginError");
    el.textContent = msg;
    el.hidden = false;
  }

  async function onLogin(e) {
    e.preventDefault();
    const pass = $("loginPassword").value;
    if (!pass) { showLoginError("Enter the admin password."); return; }
    const btn = $("loginBtn");
    btn.disabled = true;
    btn.textContent = "Checking…";
    const res = await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password: pass }) });
    btn.disabled = false;
    btn.textContent = "Unlock admin";
    if (res.ok) {
      $("loginPassword").value = "";
      $("loginError").hidden = true;
      state.session = { mode: "password", authed: true };
      enterApp();
      return;
    }
    if (res.data.error === "too_many_attempts") showLoginError(`Too many attempts — try again in ${Number(res.data.retryAfter) || 60}s.`);
    else if (res.data.error === "bad_password") showLoginError("Wrong password. Try again.");
    else showLoginError("Couldn’t sign in. Check the server, then try again.");
  }

  async function onLogout() {
    await api("/api/admin/logout", { method: "POST" });
    state.session = { mode: "password", authed: false };
    showGate("password");
  }

  // ---------------------------------------------------------------- shell
  function updateBrand(name) {
    const brand = name || "zekeispeak";
    $("brandName").textContent = brand;
    document.title = `Admin · ${brand}`;
  }

  async function enterApp() {
    $("gate").hidden = true;
    $("shell").hidden = false;
    const sess = state.session || {};
    $("logoutBtn").hidden = sess.mode !== "password";
    const mode = $("modeChip");
    mode.textContent = sess.mode === "password" ? "Signed in" : "Local mode";
    mode.classList.toggle("is-password", sess.mode === "password");
    await loadSettings();
    updateBrand(state.server ? state.server.siteName : "zekeispeak");
    showSection(state.section || "overview");
  }

  function showSection(name) {
    if (!document.querySelector(`#sec-${name}`)) return;
    state.section = name;
    document.querySelectorAll(".nav-item").forEach((b) => {
      const on = b.dataset.section === name;
      b.classList.toggle("is-on", on);
      if (on) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    document.querySelectorAll("section.section").forEach((s) => { s.hidden = s.dataset.section !== name; });
    stopLogTimer();
    if (name === "overview") loadOverview();
    else if (name === "cache") loadCache();
    else if (name === "logs") { loadLogs(); startLogTimer(); }
  }

  // ---------------------------------------------------------------- overview
  async function loadOverview() {
    const res = await api("/api/admin/overview");
    if (!res.ok) { if (res.status !== 401) toast("Couldn’t load the overview.", "error"); return; }
    renderOverview(res.data);
  }

  function kvRow(label, valueHtml, dotCls = "") {
    return `<div class="kv-row"><span class="kv-label">${esc(label)}</span><span class="kv-value">${dotCls ? `<i class="dot ${dotCls}"></i>` : ""}${valueHtml}</span></div>`;
  }

  function renderOverview(d) {
    const s = d.stats || {};
    const c = d.config || {};
    const r = d.runtime || {};
    const statCard = (label, value, sub, bad = false) =>
      `<article class="stat-card"><p class="stat-label">${esc(label)}</p><p class="stat-value${bad ? " is-bad" : ""}">${esc(value)}</p><p class="stat-sub">${esc(sub)}</p></article>`;
    $("statGrid").innerHTML = [
      statCard("Uptime", fmtDuration(d.uptimeSec), "since server boot"),
      statCard("Requests", fmtInt(s.requests), "every route"),
      statCard("Stream relay", fmtInt(s.stream), "player relay hits"),
      statCard("Errors", fmtInt(s.errors), "logged console errors", Number(s.errors) > 0),
    ].join("");
    $("overviewUpdated").textContent = `Updated ${fmtClock(d.now || Date.now())}`;

    $("configList").innerHTML = [
      kvRow("Tako key — relay + Live TV", c.takoKey ? "Configured" : "Missing", c.takoKey ? "is-ok" : "is-bad"),
      kvRow("API origin", c.apiOrigin ? "Set" : "Missing", c.apiOrigin ? "is-ok" : "is-bad"),
      kvRow("TMDB key — movie & TV catalog", c.tmdbKey ? "Configured" : "Missing (built-in fallback list)", c.tmdbKey ? "is-ok" : "is-bad"),
      kvRow("Player relay", `<code>${esc(c.playerBase)}/*</code>`),
      kvRow("Public site URL", c.siteUrl ? "Set" : "Not set", c.siteUrl ? "is-ok" : "is-off"),
      kvRow("Admin access", c.adminPassword ? "Password required" : "Localhost only", c.adminPassword ? "is-ok" : "is-off"),
      kvRow("Settings storage", d.settings && d.settings.storage === "kv"
        ? "Upstash Redis (shared) · writable"
        : `<code>${esc(d.settings && d.settings.file ? d.settings.file : "data/settings.json")}</code> · ${c.writable ? "writable" : "read-only (connect Upstash Redis on Vercel)"}`, c.writable ? "is-ok" : "is-bad"),
      kvRow("Maintenance mode", d.settings && d.settings.maintenanceEnabled
        ? (d.settings.maintenanceEnv ? "ON (forced by MAINTENANCE_MODE)" : "ON — public site hidden")
        : "Off", d.settings && d.settings.maintenanceEnabled ? "is-warn" : "is-off"),
      kvRow("Runtime", `Node ${esc(r.node || "")} · ${esc(r.platform || "")} ${esc(r.arch || "")} · pid ${esc(r.pid || "")}`),
      kvRow("Memory", `RSS ${esc(fmtBytes(r.rss))} · heap ${esc(fmtBytes(r.heapUsed))} / ${esc(fmtBytes(r.heapTotal))}`),
      kvRow("Catalog cache", `${fmtInt(d.cache && d.cache.entries)} entries · TMDB genres ${d.cache && d.cache.tmdbGenres ? "cached" : "not loaded"}`),
      kvRow("Settings updated", esc(fmtWhen(d.settings && d.settings.updatedAt))),
    ].join("");

    const catalog = (s && s.catalog) || {};
    const feeds = Object.keys(catalog).sort((a, b) => catalog[b] - catalog[a]);
    if (!feeds.length) {
      $("feedMeters").innerHTML = `<p class="placeholder">No catalog traffic yet — load the site once and refresh.</p>`;
    } else {
      const max = Math.max(1, ...feeds.map((k) => Number(catalog[k]) || 0));
      $("feedMeters").innerHTML = feeds.map((k) => {
        const n = Number(catalog[k]) || 0;
        return `<div class="meter"><span class="meter-name" title="${esc(k)}">${esc(k)}</span><span class="meter-bar"><i style="width:${Math.max(3, Math.round((n / max) * 100))}%"></i></span><span class="meter-count">${fmtInt(n)}</span></div>`;
      }).join("");
    }
  }

  async function runDiag() {
    const btn = $("diagBtn");
    btn.disabled = true;
    btn.textContent = "Running…";
    $("diagList").innerHTML = `<div class="check-row is-running"><span class="dot"></span><span class="check-name">Probing upstreams…</span><span class="check-detail">TMDB, AniList, Tako live, relay and storage</span><span class="check-ms"></span><span class="check-badge">Wait</span></div>`;
    const res = await api("/api/admin/diag");
    btn.disabled = false;
    btn.textContent = "Run checks";
    if (!res.ok) {
      $("diagStamp").textContent = "Failed";
      $("diagList").innerHTML = `<p class="placeholder">Diagnostics failed${res.data && res.data.message ? `: ${esc(res.data.message)}` : "."}</p>`;
      return;
    }
    const checks = res.data.checks || [];
    $("diagStamp").textContent = `Last run ${fmtClock(res.data.ranAt || Date.now())}`;
    $("diagList").innerHTML = checks.length
      ? checks.map((chk) => `<div class="check-row ${chk.ok ? "is-ok" : "is-fail"}">
          <span class="dot"></span>
          <span class="check-name">${esc(chk.name)}</span>
          <span class="check-detail">${esc(chk.detail || "")}</span>
          <span class="check-ms">${Number(chk.ms) || 0} ms</span>
          <span class="check-badge">${chk.ok ? "OK" : "Failed"}</span>
        </div>`).join("")
      : `<p class="placeholder">No checks ran.</p>`;
  }

  // ---------------------------------------------------------------- site settings
  function siteFromServer(s) {
    const enabledTabs = {};
    for (const t of TAB_IDS) enabledTabs[t] = !(s.enabledTabs && s.enabledTabs[t] === false);
    const w = s.welcome || {};
    return {
      siteName: s.siteName || "zekeispeak",
      announcement: s.announcement || "",
      defaultTab: TAB_IDS.includes(s.defaultTab) ? s.defaultTab : "trending",
      enabledTabs,
      welcome: {
        enabled: w.enabled !== false,
        title: w.title || s.siteName || "zekeispeak",
        accent: w.accent === undefined ? "Movies" : String(w.accent || ""),
        text: w.text || "Hope you have a great experience here.",
      },
    };
  }

  function readSiteForm() {
    const enabledTabs = {};
    for (const t of TAB_IDS) enabledTabs[t] = $(`tab-${t}`).checked;
    return {
      siteName: $("fSiteName").value.trim(),
      announcement: $("fAnnouncement").value.trim(),
      defaultTab: $("fDefaultTab").value,
      enabledTabs,
      welcome: {
        enabled: $("fWelcomeEnabled").checked,
        title: $("fWelcomeTitle").value.trim(),
        accent: $("fWelcomeAccent").value.trim(),
        text: $("fWelcomeText").value.trim(),
      },
    };
  }

  async function loadSettings() {
    const res = await api("/api/admin/settings");
    if (!res.ok) {
      if (res.status !== 401) toast(res.data.message || "Couldn’t load settings.", "error");
      return;
    }
    state.server = res.data.settings;
    state.writable = res.data.writable !== false;
    state.maintEnv = res.data.maintenanceEnv === true;
    state.publicUrl = res.data.publicUrl || "";
    state.pins = clone(state.server.pinned || []);
    renderSiteForm();
    renderMaintForm();
    renderPins();
    renderPinResults();
    applyWritable();
  }

  function applyWritable() {
    $("readOnlyNote").hidden = state.writable;
    $("maintReadOnlyNote").hidden = state.writable;
    $("maintEnvNote").hidden = !state.maintEnv;
    $("siteSave").disabled = !state.writable;
    $("siteReset").disabled = !state.writable;
    $("pinsSave").disabled = !state.writable;
    $("maintSave").disabled = !state.writable;
    $("fMaintMessage").disabled = !state.writable;
    $("fMaintEnabled").disabled = state.maintEnv || !state.writable;
  }

  function syncDefaultOptions(prefer) {
    const sel = $("fDefaultTab");
    const want = prefer || sel.value;
    const enabled = {};
    for (const t of TAB_IDS) enabled[t] = $(`tab-${t}`).checked;
    sel.innerHTML = TAB_IDS.map((t) => `<option value="${t}"${enabled[t] ? "" : " disabled"}>${esc(TAB_LABELS[t])}</option>`).join("");
    sel.value = enabled[want] ? want : (TAB_IDS.find((t) => enabled[t]) || "trending");
  }

  function syncWelcomeFields() {
    const on = $("fWelcomeEnabled").checked;
    $("welcomeFields").classList.toggle("is-off", !on);
    $("welcomeFields").querySelectorAll("input").forEach((i) => { i.disabled = !on; });
  }

  function updateAnnounceCount() {
    $("announceCount").textContent = String($("fAnnouncement").value.length);
  }

  function syncSiteDirty() {
    if (!state.server) return;
    const dirty = JSON.stringify(readSiteForm()) !== JSON.stringify(siteFromServer(state.server));
    $("siteDirty").hidden = !dirty;
  }

  function renderSiteForm() {
    if (!state.server) return;
    const s = siteFromServer(state.server);
    $("fSiteName").value = s.siteName;
    $("fSiteName").dataset.prevName = s.siteName;
    $("fAnnouncement").value = s.announcement;
    for (const t of TAB_IDS) $(`tab-${t}`).checked = s.enabledTabs[t];
    syncDefaultOptions(s.defaultTab);
    $("fWelcomeEnabled").checked = s.welcome.enabled;
    $("fWelcomeTitle").value = s.welcome.title;
    $("fWelcomeAccent").value = s.welcome.accent;
    $("fWelcomeText").value = s.welcome.text;
    syncWelcomeFields();
    updateAnnounceCount();
    syncSiteDirty();
  }

  async function saveSite() {
    if (!state.server || !state.writable) return;
    const btn = $("siteSave");
    btn.disabled = true;
    btn.textContent = "Saving…";
    const payload = { ...state.server, ...readSiteForm(), pinned: state.server.pinned };
    const res = await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ settings: payload }) });
    btn.disabled = false;
    btn.textContent = "Save changes";
    if (!res.ok) {
      toast(res.data.message || "Couldn’t save settings.", "error");
      if (res.data.error === "settings_read_only") { state.writable = false; applyWritable(); }
      return;
    }
    state.server = res.data.settings;
    renderSiteForm();
    renderMaintIndicators();
    updateMaintPreview();
    syncPinsDirty();
    updateBrand(state.server.siteName);
    toast("Site settings saved. Reload the site to see them.");
  }

  function armReset() {
    const btn = $("siteReset");
    if (state.resetArmed) {
      clearTimeout(state.resetArmed);
      state.resetArmed = 0;
      resetSite();
      return;
    }
    btn.textContent = "Click again to reset everything";
    state.resetArmed = setTimeout(() => {
      state.resetArmed = 0;
      btn.textContent = "Reset all to defaults";
    }, 3500);
  }

  async function resetSite() {
    const btn = $("siteReset");
    btn.disabled = true;
    const res = await api("/api/admin/settings/reset", { method: "POST" });
    btn.textContent = "Reset all to defaults";
    btn.disabled = !state.writable;
    if (!res.ok) {
      toast(res.data.message || "Couldn’t reset settings.", "error");
      if (res.data.error === "settings_read_only") { state.writable = false; applyWritable(); }
      return;
    }
    state.server = res.data.settings;
    state.pins = clone(state.server.pinned || []);
    renderSiteForm();
    renderMaintForm();
    renderPins();
    renderPinResults();
    updateBrand(state.server.siteName);
    toast("Everything reset to defaults.");
  }

  // ---------------------------------------------------------------- maintenance
  function maintFromServer() {
    const m = (state.server && state.server.maintenance) || {};
    return {
      enabled: m.enabled === true,
      message: String(m.message || "").trim(),
    };
  }

  function readMaintForm() {
    const stored = maintFromServer();
    return {
      // When MAINTENANCE_MODE forces maintenance on, the switch shows the forced state and
      // the stored flag is left as it was.
      enabled: state.maintEnv ? stored.enabled : $("fMaintEnabled").checked,
      message: $("fMaintMessage").value.trim(),
    };
  }

  function effectiveMaintOn() {
    return Boolean(state.maintEnv || (state.server && state.server.maintenance && state.server.maintenance.enabled === true));
  }

  function updateMaintPreview() {
    const msg = $("fMaintMessage").value.trim() || DEFAULT_MAINT_MESSAGE;
    const name = $("fSiteName").value.trim() || (state.server && state.server.siteName) || "zekeispeak";
    $("mpName").textContent = name;
    $("mpText").textContent = msg;
    $("maintCount").textContent = String($("fMaintMessage").value.length);
  }

  function syncMaintDirty() {
    if (!state.server) return;
    const dirty = JSON.stringify(readMaintForm()) !== JSON.stringify(maintFromServer());
    $("maintDirty").hidden = !dirty;
    $("fMaintEnabledText").textContent = $("fMaintEnabled").checked ? "On" : "Off";
    updateMaintPreview();
  }

  function renderMaintIndicators() {
    const on = effectiveMaintOn();
    $("maintBanner").hidden = !on;
    $("navMaintBadge").hidden = !on;
    $("maintCard").classList.toggle("is-on", on);
    if (state.maintEnv) {
      $("maintStateLabel").textContent = "Maintenance is forced ON by environment";
      $("maintStateSub").textContent = "MAINTENANCE_MODE is set on the server. Remove it there and redeploy to turn maintenance off.";
    } else if (on) {
      $("maintStateLabel").textContent = "Public site is in maintenance mode";
      $("maintStateSub").textContent = "Visitors get the 503 maintenance page instead of the site. Admin stays open.";
    } else {
      $("maintStateLabel").textContent = "Public site is live";
      $("maintStateSub").textContent = "Visitors see the normal site.";
    }
  }

  function renderMaintForm() {
    if (!state.server) return;
    const m = maintFromServer();
    $("fMaintEnabled").checked = state.maintEnv ? true : m.enabled;
    $("fMaintMessage").value = m.message;
    if (state.publicUrl) $("maintVisit").href = `${state.publicUrl}/`;
    renderMaintIndicators();
    syncMaintDirty();
  }

  async function saveMaint() {
    if (!state.server || !state.writable) return;
    const btn = $("maintSave");
    btn.disabled = true;
    btn.textContent = "Saving…";
    const payload = { ...state.server, maintenance: readMaintForm() };
    const res = await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ settings: payload }) });
    btn.textContent = "Save maintenance settings";
    btn.disabled = !state.writable;
    if (!res.ok) {
      toast(res.data.message || "Couldn’t save maintenance settings.", "error");
      if (res.data.error === "settings_read_only") { state.writable = false; applyWritable(); }
      return;
    }
    state.server = res.data.settings;
    renderMaintForm();
    syncSiteDirty();
    const nowOn = effectiveMaintOn();
    toast(nowOn ? "Maintenance mode is ON — the public site now shows the maintenance page." : "Maintenance is off — the public site is live again.");
  }

  // ---------------------------------------------------------------- hero picks
  function pinFromItem(item) {
    const pin = {
      key: `${item.type}:${item.id}`,
      id: Number(item.id),
      type: item.type,
      title: String(item.title || "").trim(),
      date: String(item.date || ""),
      year: item.year ?? null,
      overview: String(item.overview || ""),
      poster: item.poster || null,
      backdrop: item.backdrop || null,
      rating: Number(item.rating) > 0 ? Math.round(Number(item.rating) * 10) / 10 : null,
      votes: Number(item.votes) || 0,
      genres: Array.isArray(item.genres) ? item.genres.slice(0, 6) : [],
    };
    if (item.type === "anime") {
      pin.format = item.format || null;
      pin.episodes = Number(item.episodes) || null;
      pin.altTitle = String(item.altTitle || "");
    }
    return pin;
  }

  function pinMeta(pin) {
    return [
      KIND[pin.type] || "Film",
      pin.year || null,
      Number(pin.rating) > 0 ? `★ ${Number(pin.rating).toFixed(1)}` : null,
    ].filter(Boolean).join(" · ");
  }

  function syncPinsDirty() {
    if (!state.server) return;
    const dirty = JSON.stringify(state.pins) !== JSON.stringify(state.server.pinned || []);
    $("pinsDirty").hidden = !dirty;
  }

  function renderPins() {
    $("pinCount").textContent = `${state.pins.length} of ${PIN_MAX}`;
    if (!state.pins.length) {
      $("pinList").innerHTML = `<p class="placeholder">No pinned titles — the hero picks automatically from whichever shelf is open.</p>`;
    } else {
      $("pinList").innerHTML = state.pins.map((p, i) => {
        const art = p.backdrop || p.poster;
        return `<article class="pin-row">
          <span class="pin-index">${i + 1}</span>
          <span class="pin-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" />` : esc(monogram(p.title))}</span>
          <span class="pin-info"><b>${esc(p.title)}</b><small>${esc(pinMeta(p))}</small></span>
          <span class="pin-actions">
            <button class="icon-btn" type="button" data-pin-up="${i}" aria-label="Move ${esc(p.title)} up"${i === 0 ? " disabled" : ""}>${ICON_UP}</button>
            <button class="icon-btn" type="button" data-pin-down="${i}" aria-label="Move ${esc(p.title)} down"${i === state.pins.length - 1 ? " disabled" : ""}>${ICON_DOWN}</button>
            <button class="icon-btn icon-danger" type="button" data-pin-remove="${i}" aria-label="Remove ${esc(p.title)} from pinned">${ICON_X}</button>
          </span>
        </article>`;
      }).join("");
    }
    syncPinsDirty();
    renderPinResults();
  }

  let pinMsgTimer = 0;
  function pinMessage(text, isError = false, sticky = false) {
    const el = $("pinMsg");
    clearTimeout(pinMsgTimer);
    el.hidden = !text;
    el.textContent = text || "";
    el.classList.toggle("is-error", Boolean(isError));
    if (text && !sticky) pinMsgTimer = setTimeout(() => { el.hidden = true; }, 4200);
  }

  function renderPinResults() {
    const list = state.pinResults;
    if (!list.length) { $("pinResults").innerHTML = ""; return; }
    const full = state.pins.length >= PIN_MAX;
    $("pinResults").innerHTML = list.map((item, i) => {
      const key = `${item.type}:${item.id}`;
      const pinned = state.pins.some((p) => p.key === key);
      const label = pinned ? "Pinned" : full ? "Full" : "Pin";
      const art = item.poster || item.backdrop;
      return `<article class="result-row">
        <span class="result-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" />` : esc(monogram(item.title))}</span>
        <span class="result-info"><b>${esc(item.title)}</b><small>${esc([KIND[item.type] || "Film", item.year || null, Number(item.rating) > 0 ? `★ ${Number(item.rating).toFixed(1)}` : null].filter(Boolean).join(" · "))}</small></span>
        <button class="btn btn-ghost btn-sm" type="button" data-pin-add="${i}"${pinned || full ? " disabled" : ""}>${pinned ? "Pinned" : label}</button>
      </article>`;
    }).join("");
  }

  async function searchPinTitles(e) {
    if (e) e.preventDefault();
    const q = $("pinQuery").value.trim();
    if (!q) { pinMessage("Type a title to search.", true); $("pinQuery").focus(); return; }
    const source = $("pinSource").value;
    const btn = $("pinSearchBtn");
    btn.disabled = true;
    pinMessage("Searching…", false, true);
    const params = source === "anime" ? { feed: "search", type: "anime", q } : { feed: "search", q };
    const res = await api(`/api/catalog?${new URLSearchParams(params).toString()}`);
    btn.disabled = false;
    if (!res.ok) {
      state.pinResults = [];
      renderPinResults();
      pinMessage(res.status === 503 ? "That catalog isn’t configured on this server." : "Search failed — try again in a moment.", true);
      return;
    }
    const items = (res.data.items || []).filter((x) => x && (x.type === "movie" || x.type === "tv" || x.type === "anime")).slice(0, 12);
    state.pinResults = items;
    renderPinResults();
    pinMessage(items.length ? "" : `No matches for “${q}”.`, false);
  }

  function addPin(index) {
    const item = state.pinResults[index];
    if (!item) return;
    const pin = pinFromItem(item);
    if (state.pins.some((p) => p.key === pin.key)) return;
    if (state.pins.length >= PIN_MAX) { pinMessage(`Up to ${PIN_MAX} pinned titles. Remove one first.`, true); return; }
    state.pins.push(pin);
    renderPins();
    pinMessage(`Pinned “${pin.title}”. Save hero picks to apply.`, false);
  }

  function movePin(index, delta) {
    const to = index + delta;
    if (to < 0 || to >= state.pins.length) return;
    const [item] = state.pins.splice(index, 1);
    state.pins.splice(to, 0, item);
    renderPins();
  }

  function removePin(index) {
    if (index < 0 || index >= state.pins.length) return;
    state.pins.splice(index, 1);
    renderPins();
  }

  async function savePins() {
    if (!state.server || !state.writable) return;
    const btn = $("pinsSave");
    btn.disabled = true;
    btn.textContent = "Saving…";
    const res = await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ settings: { ...state.server, pinned: state.pins } }) });
    btn.disabled = false;
    btn.textContent = "Save hero picks";
    if (!res.ok) {
      toast(res.data.message || "Couldn’t save hero picks.", "error");
      if (res.data.error === "settings_read_only") { state.writable = false; applyWritable(); }
      return;
    }
    state.server = res.data.settings;
    state.pins = clone(state.server.pinned || []);
    renderPins();
    renderMaintIndicators();
    syncSiteDirty();
    toast(state.pins.length ? "Hero picks saved. Reload the site to see them." : "Hero picks cleared — automatic rotation is back.");
  }

  // ---------------------------------------------------------------- cache
  async function loadCache() {
    const res = await api("/api/admin/cache");
    if (!res.ok) { if (res.status !== 401) toast("Couldn’t load the cache.", "error"); return; }
    state.cache = res.data.entries || [];
    renderCache();
  }

  function renderCache() {
    const entries = state.cache;
    $("cacheEmpty").hidden = entries.length > 0;
    $("cacheClearAll").disabled = !entries.length;
    $("cacheBody").innerHTML = entries.map((e) => `<tr>
      <td><span class="cache-key">${esc(e.key)}</span></td>
      <td class="cache-num">${esc(fmtAge(e.ageSec))}</td>
      <td class="cache-num">${esc(fmtAge(e.ttlSec))}</td>
      <td><span class="badge ${e.expired ? "is-expired" : "is-fresh"}">${e.expired ? "Expired" : "Fresh"}</span></td>
      <td><button class="btn btn-ghost btn-sm" type="button" data-cache-clear="${esc(e.key)}">Clear</button></td>
    </tr>`).join("");
  }

  async function clearCache(key) {
    const res = await api("/api/admin/cache/clear", { method: "POST", body: JSON.stringify(key ? { key } : {}) });
    if (!res.ok) { toast("Couldn’t clear the cache.", "error"); return; }
    toast(key ? "Entry cleared — it refills on the next request." : `Cache cleared (${Number(res.data.cleared) || 0} removed).`);
    loadCache();
  }

  // ---------------------------------------------------------------- logs
  async function loadLogs() {
    const res = await api("/api/admin/logs?limit=300");
    if (!res.ok) return;
    state.logs = (res.data.entries || []).slice().reverse();
    renderLogs();
  }

  function renderLogs() {
    const list = state.logs.filter((e) => state.logLevel === "all" || e.level === state.logLevel || (state.logLevel === "info" && !LOG_LEVELS.includes(e.level)));
    const view = $("logView");
    if (!list.length) {
      view.innerHTML = `<p class="placeholder">${state.logs.length ? "No lines at this level." : "No log lines yet."}</p>`;
      return;
    }
    const top = view.scrollTop;
    view.innerHTML = list.map((e) => {
      const level = e.level === "error" ? "error" : e.level === "warn" ? "warn" : "info";
      return `<div class="log-line is-${level}"><span class="log-time">${esc(fmtClock(e.t))}</span><span class="log-level">${level}</span><span class="log-msg">${esc(e.msg)}</span></div>`;
    }).join("");
    view.scrollTop = top;
  }

  function stopLogTimer() {
    if (state.logTimer) { clearInterval(state.logTimer); state.logTimer = 0; }
  }

  function startLogTimer() {
    stopLogTimer();
    if (state.section !== "logs" || !$("logsAuto").checked) return;
    state.logTimer = setInterval(loadLogs, 3000);
  }

  async function clearLogs() {
    const res = await api("/api/admin/logs/clear", { method: "POST" });
    if (!res.ok) { toast("Couldn’t clear the logs.", "error"); return; }
    state.logs = [];
    renderLogs();
    toast("Logs cleared.");
  }

  // ---------------------------------------------------------------- bindings
  function bind() {
    document.querySelectorAll(".nav-item").forEach((b) => b.addEventListener("click", () => showSection(b.dataset.section)));
    $("loginForm").addEventListener("submit", onLogin);
    $("logoutBtn").addEventListener("click", onLogout);
    $("diagBtn").addEventListener("click", runDiag);

    // Site form
    ["fSiteName", "fAnnouncement", "fWelcomeTitle", "fWelcomeAccent", "fWelcomeText"].forEach((id) => {
      $(id).addEventListener("input", () => {
        if (id === "fSiteName") {
          // Keep the welcome title following the site name until it has been customized.
          const prevName = $("fSiteName").dataset.prevName || "";
          const wt = $("fWelcomeTitle");
          if (!wt.value.trim() || wt.value.trim() === prevName) wt.value = $("fSiteName").value.trim();
          $("fSiteName").dataset.prevName = $("fSiteName").value.trim();
        }
        updateAnnounceCount();
        syncSiteDirty();
      });
    });
    $("fWelcomeEnabled").addEventListener("change", () => { syncWelcomeFields(); syncSiteDirty(); });
    $("fDefaultTab").addEventListener("change", syncSiteDirty);
    document.querySelectorAll("[data-tab-toggle]").forEach((box) => {
      box.addEventListener("change", () => {
        if (!TAB_IDS.some((t) => $(`tab-${t}`).checked)) box.checked = true; // keep at least one shelf
        syncDefaultOptions();
        syncSiteDirty();
      });
    });
    $("siteSave").addEventListener("click", saveSite);
    $("siteReset").addEventListener("click", armReset);

    // Maintenance
    $("fMaintEnabled").addEventListener("change", syncMaintDirty);
    $("fMaintMessage").addEventListener("input", syncMaintDirty);
    $("fSiteName").addEventListener("input", () => { if (state.server) updateMaintPreview(); });
    $("maintSave").addEventListener("click", saveMaint);
    $("maintBannerBtn").addEventListener("click", () => showSection("maintenance"));

    // Hero picks
    $("pinSearchForm").addEventListener("submit", searchPinTitles);
    $("pinSource").addEventListener("change", () => { state.pinResults = []; renderPinResults(); pinMessage(""); });
    $("pinList").addEventListener("click", (e) => {
      const up = e.target.closest("[data-pin-up]");
      const down = e.target.closest("[data-pin-down]");
      const rm = e.target.closest("[data-pin-remove]");
      if (up) movePin(Number(up.dataset.pinUp), -1);
      else if (down) movePin(Number(down.dataset.pinDown), 1);
      else if (rm) removePin(Number(rm.dataset.pinRemove));
      else return;
      const active = document.activeElement;
      if (active && active.disabled) $("pinList").querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    });
    $("pinResults").addEventListener("click", (e) => {
      const add = e.target.closest("[data-pin-add]");
      if (add) addPin(Number(add.dataset.pinAdd));
    });
    $("pinsSave").addEventListener("click", savePins);

    // Cache
    $("cacheRefresh").addEventListener("click", loadCache);
    $("cacheClearAll").addEventListener("click", () => clearCache(""));
    $("cacheBody").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cache-clear]");
      if (btn) clearCache(btn.dataset.cacheClear);
    });

    // Logs
    $("logsRefresh").addEventListener("click", loadLogs);
    $("logsClear").addEventListener("click", clearLogs);
    $("logsAuto").addEventListener("change", startLogTimer);
    $("logFilters").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-level]");
      if (!chip) return;
      state.logLevel = chip.dataset.level;
      $("logFilters").querySelectorAll("[data-level]").forEach((b) => b.classList.toggle("is-on", b === chip));
      renderLogs();
    });
  }

  async function init() {
    bind();
    const res = await api("/api/admin/session");
    const sess = res.ok ? res.data : { mode: "offline", authed: false };
    state.session = sess;
    if (sess.authed) enterApp();
    else showGate(sess.mode);
  }

  init();
})();
