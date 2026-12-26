// ============================================================================
// Tako player relay — runs on your server. The app key never reaches the browser.
// Mount at /stream/* (or any base you pass in), behind the same origin as the site.
// ============================================================================
// The key stays on the server.
const METHODS = ["GET", "HEAD", "POST"];
const FORWARD = [
  "accept", "accept-language", "content-type", "if-modified-since", "if-none-match", "if-range", "range",
  "user-agent", "x-tako-embed-session",
];
// required: the player page's own headers, above all its content-security-policy, reach the browser
// as tako sent them. Nothing around this route may replace them or add a second policy
const PASS_BACK = [
  "accept-ranges", "cache-control", "content-language", "content-length", "content-range", "content-security-policy",
  "content-type", "cross-origin-resource-policy", "etag", "last-modified", "permissions-policy", "referrer-policy",
  "retry-after", "vary", "x-content-type-options",
];
const MAX_BODY = 256 * 1024;
/** tako's side of the relay; your side is `base`, which is this unless you choose another */
const TAKO_BASE = "/stream";

/**
 * the path the relay answers under, without a trailing slash: "/stream" by default, or one or more
 * segments of your own ("/watch", "/media/player"). Throws on anything else, so a typo fails at
 * startup instead of quietly relaying the wrong paths.
 */
export function playerBase(base = TAKO_BASE) {
  const value = String(base).replace(/\/+$/, "");
  if (!/^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+$/.test(value)) {
    throw new TypeError(`base must be a path such as /stream or /media/player, not ${JSON.stringify(base)}`);
  }
  return value;
}

/** whether a path is tako's, for servers that mount this beside other routes */
export function isPlayerPath(pathname, base = TAKO_BASE) {
  return pathname.startsWith(playerBase(base) + "/");
}

/** a POST's body, or null once it is over MAX_BODY: a visitor can't make your server hold more */
async function readBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return null;
  const parts = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      // not awaited: the 413 doesn't wait for the sender
      reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}

/**
 * request: the browser's request to /stream/* (or `<base>/*`) on your domain.
 * API_ORIGIN: the API's origin. TAKO_KEY: your app key (server-side only).
 * viewerIp: the viewer's real address (behind a load balancer or CDN, the one it reports).
 * viewer: optional, your signed-in user's id, for saved playback progress.
 * base: optional, the path this route is mounted at, "/stream" when left out. Your iframes then
 * point at `<base>/play/…`; tako still sees /stream/*, so nothing else changes.
 * @param {Request} request
 * @param {{ API_ORIGIN: string, TAKO_KEY: string, viewerIp?: string, viewer?: string, base?: string }} options
 */
export async function playerProxy(request, { API_ORIGIN, TAKO_KEY, viewerIp, viewer, base }) {
  const root = playerBase(base);
  const url = new URL(request.url);
  if (!isPlayerPath(url.pathname, root)) return new Response(null, { status: 404 });
  // the path under your base, which tako answers under its own /stream/
  const rest = url.pathname.slice(root.length);
  if (!METHODS.includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: METHODS.join(", ") } });
  }
  // refused as tako refuses it. Some of these ids (a name in Japanese) can't be a header at all, and
  // setting one would throw into your server
  if (viewer && !/^[\x21-\x7e]{1,128}$/.test(String(viewer))) {
    return Response.json(
      { error: { code: "invalid_request", message: "viewer must be 1 to 128 printable ASCII characters with no spaces" } },
      { status: 422, headers: { "cache-control": "no-store" } },
    );
  }
  // cookies and your own authorization headers are never forwarded
  const headers = new Headers({ "x-tako-proxy": TAKO_KEY, "accept-encoding": "identity" });
  if (viewerIp) headers.set("x-tako-viewer-ip", viewerIp);
  if (viewer) headers.set("x-tako-viewer", String(viewer));
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let body;
  if (request.method === "POST") {
    try {
      body = await readBody(request);
    } catch {
      // the browser left before it sent everything
      return new Response(null, { status: 400 });
    }
    if (!body) return new Response(null, { status: 413 });
  }
  const apiOrigin = String(API_ORIGIN || "").replace(/\/+$/, "");
  if (!apiOrigin || !TAKO_KEY || /^YOUR_/.test(TAKO_KEY)) {
    return Response.json(
      { error: { code: "relay_unconfigured", message: "Set API_ORIGIN and TAKO_KEY on the server" } },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
  let upstream;
  try {
    upstream = await fetch(new URL(TAKO_BASE + rest + url.search, apiOrigin), {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: request.signal,
    });
  } catch {
    return new Response(null, { status: 502 });
  }
  // the only redirect relayed is a play path's, to its new link on this same site
  const out = new Headers();
  if (upstream.status >= 300 && upstream.status < 400 && upstream.status !== 304) {
    const location = upstream.headers.get("location") ?? "";
    if (!location.startsWith(TAKO_BASE + "/embed/")) return new Response(null, { status: 502 });
    out.set("location", root + location.slice(TAKO_BASE.length));
  }
  for (const name of PASS_BACK) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  // video, play redirects and player data carry a viewer's pass or session: no shared cache may
  // keep them. the player's scripts and artwork keep the API's own caching
  const shared = rest.startsWith("/assets/") || rest.startsWith("/!cover!/");
  if (!shared && !/no-store/.test(out.get("cache-control") ?? "")) {
    out.set("cache-control", "private, no-cache");
  }
  // streamed through, not buffered
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: out });
}
