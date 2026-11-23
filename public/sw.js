/* Harakat o'yinlari — service worker: keeps the big engine files on the device (engine/net/assetCache.ts registers it).
 *
 * The large, rarely changing files: /models/ (MediaPipe + MoveNet), /mediapipe/ (wasm engine), /textures/, /audio/, /sounds/,
 * /detect-gpu/, /brand/ — cache first (below).
 *
 * The app (a PWA, also offline): the scripts and styles under /_next/static/ never change under the same name (cache first), the
 * pages are network first (a deploy shows up at once) and come from the device when there is no connection. "Oflayn uchun yuklab
 * olish" (engine/net/offline.ts) sends {type:"precache", urls} with the pages to keep; their scripts are stored with them.
 * API calls (/api/) never go through here.
 *
 * - cache first: a file that was downloaded once opens from the device, also on a bad connection;
 * - one download per file: when the page warms a file and a worker asks for the same one at the same time, both get the same download;
 * - at most once a day a file is re-checked in the background with its ETag (a cheap 304 when nothing changed); a changed file is stored
 *   and used from the next visit on;
 * - Range requests (audio streaming) and anything that is not a plain same-origin GET pass straight through.
 * Camera pictures never pass here: they never leave the device.
 */
/* eslint-disable no-restricted-globals */

const CACHE = "harakat-assets-v1";
const META = "harakat-assets-meta-v1";
const PREFIXES = ["/models/", "/mediapipe/", "/textures/", "/audio/", "/sounds/", "/detect-gpu/", "/brand/"];
/** the app itself: pages + their scripts (separate from the big files) */
const APP = "harakat-app-v1";
/** the app cache keeps at most this many scripts (old builds are dropped first) */
const APP_MAX = 600;
const RECHECK_MS = 24 * 3600 * 1000;

/** downloads in progress: url -> Promise<Response> (the untouched original; every user gets a clone) */
const inflight = new Map();
/** background re-checks in progress */
const checking = new Set();

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if ((k.startsWith("harakat-assets") && k !== CACHE && k !== META) || (k.startsWith("harakat-app") && k !== APP)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

function handled(req) {
  if (req.method !== "GET" || req.headers.has("range")) return false;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.search) return false;
  return PREFIXES.some((p) => u.pathname.startsWith(p));
}

/** The copy that is stored: same body and type; length / encoding headers dropped when the network copy was compressed. */
function storable(res) {
  const h = new Headers(res.headers);
  if (h.has("content-encoding")) {
    h.delete("content-encoding");
    h.delete("content-length");
  }
  return new Response(res.body, { status: 200, statusText: "OK", headers: h });
}

async function remember(url, res) {
  const meta = await caches.open(META);
  await meta.put(url, new Response(JSON.stringify({ at: Date.now(), etag: res.headers.get("etag") || "" }), { headers: { "content-type": "application/json" } }));
}

/** Network download shared by everyone who asks for `url` meanwhile; stored when complete. */
function download(url, waitUntil) {
  let p = inflight.get(url);
  if (!p) {
    p = fetch(url, { credentials: "same-origin" });
    inflight.set(url, p);
    const done = p
      .then(async (res) => {
        if (res.status !== 200) return;
        const c = await caches.open(CACHE);
        await c.put(url, storable(res.clone()));
        await remember(url, res);
      })
      .catch(() => undefined) // full disk / quota / aborted: the page still got its file
      .finally(() => inflight.delete(url));
    waitUntil(done);
  }
  return p.then((res) => res.clone());
}

async function recheck(url) {
  if (checking.has(url)) return;
  checking.add(url);
  try {
    const meta = await caches.open(META);
    const m = await meta.match(url);
    const info = m ? await m.json() : { at: 0, etag: "" };
    if (Date.now() - info.at < RECHECK_MS) return;
    const res = await fetch(url, { cache: "no-store", credentials: "same-origin", headers: info.etag ? { "if-none-match": info.etag } : {} });
    if (res.status === 304) {
      await remember(url, new Response(null, { headers: { etag: info.etag } }));
    } else if (res.status === 200) {
      const etag = res.headers.get("etag") || "";
      if (etag && etag === info.etag) {
        await res.body?.cancel();
        await remember(url, res);
      } else {
        const c = await caches.open(CACHE);
        await c.put(url, storable(res.clone()));
        await remember(url, res);
      }
    }
  } catch {
    /* offline: try again next time */
  } finally {
    checking.delete(url);
  }
}

// ------------------------------------------------------------------------------------------- the app (pages + scripts)

/** a page: the key is the path only (?autostart=1 and the like open the same page) */
function pageKey(u) {
  return new URL(u.pathname, u.origin).href;
}

async function trimApp(c) {
  const keys = await c.keys();
  if (keys.length > APP_MAX) for (const k of keys.slice(0, keys.length - APP_MAX)) await c.delete(k);
}

/** network first; a page from the device when offline (or the home page as the last resort) */
async function page(e, u) {
  const c = await caches.open(APP);
  try {
    const res = await fetch(e.request);
    if (res.status === 200 && (res.headers.get("content-type") || "").includes("text/html")) e.waitUntil(c.put(pageKey(u), res.clone()));
    return res;
  } catch (err) {
    const hit = (await c.match(pageKey(u))) || (await c.match(new URL("/", u.origin).href));
    if (hit) return hit;
    throw err;
  }
}

/** /_next/static: the name changes with the content, so a stored copy is always right */
async function staticFile(e, req) {
  const c = await caches.open(APP);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) e.waitUntil(c.put(req.url, res.clone()).then(() => trimApp(c)));
  return res;
}

/** the scripts / styles a page or a script names: "/_next/static/…" in a page, "static/chunks/…" (loaded later) in a script */
function refs(text) {
  const out = new Set();
  for (const m of text.match(/\/_next\/static\/[^"'\\\s)]+/g) || []) out.add(m);
  for (const m of text.match(/static\/(?:chunks|css|media)\/[A-Za-z0-9_.~-]+\.(?:js|css|woff2)/g) || []) out.add("/_next/" + m);
  return out;
}

/** keep pages, every script / style they name, and the scripts those load later (followed through) on the device */
async function precache(urls, port) {
  const c = await caches.open(APP);
  const seen = new Set();
  const queue = [];
  const follow = (text) => {
    for (const a of refs(text)) {
      const abs = new URL(a, self.location.origin).href;
      if (!seen.has(abs)) {
        seen.add(abs);
        queue.push(abs);
      }
    }
  };
  let done = 0;
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (res.status === 200) {
        follow(await res.clone().text());
        await c.put(pageKey(new URL(url, self.location.origin)), res);
      }
    } catch {
      /* offline: skip */
    }
    done++;
    if (port) port.postMessage({ type: "progress", done, total: urls.length });
  }
  // the scripts, breadth first (a script may load more scripts later: those are followed too)
  for (let i = 0; i < queue.length && i < APP_MAX; i++) {
    const abs = queue[i];
    try {
      let r = await c.match(abs);
      if (!r) {
        r = await fetch(abs);
        if (r.status !== 200) continue;
        await c.put(abs, r.clone());
      }
      if (abs.endsWith(".js")) follow(await r.text());
    } catch {
      /* skip one file */
    }
  }
  if (port) port.postMessage({ type: "done" });
}

self.addEventListener("message", (e) => {
  const m = e.data;
  if (m && m.type === "precache" && Array.isArray(m.urls)) e.waitUntil(precache(m.urls.slice(0, 200), e.ports && e.ports[0]));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method === "GET") {
    const u = new URL(req.url);
    if (u.origin === self.location.origin && !u.pathname.startsWith("/api/")) {
      if (req.mode === "navigate") {
        e.respondWith(page(e, u));
        return;
      }
      if (u.pathname.startsWith("/_next/static/")) {
        e.respondWith(staticFile(e, req));
        return;
      }
    }
  }
  if (!handled(req)) return;
  const url = new URL(req.url).href;
  e.respondWith(
    (async () => {
      try {
        const c = await caches.open(CACHE);
        const hit = await c.match(url);
        if (hit) {
          e.waitUntil(recheck(url));
          return hit;
        }
      } catch {
        /* storage unavailable: network */
      }
      return download(url, (p) => e.waitUntil(p));
    })(),
  );
});
