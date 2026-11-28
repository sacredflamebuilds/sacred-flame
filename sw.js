'use strict';
// Case 001 service worker. Plan 4.2: whole file list cached in one
// all-or-nothing step, cache first, page loads fall back to index.html,
// a new version waits until the next launch.
const BUILD = "M4-2c62598";
const FILES = ["index.html", "tokens.css", "documents.css", "styles.css", "content.js", "art.js", "doc-render.js", "engine.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "atkinson-hyperlegible-latin-400-normal.woff2", "atkinson-hyperlegible-latin-700-normal.woff2", "cinzel-latin-400-normal.woff2", "cinzel-latin-700-normal.woff2", "illus-crime-scene.webp", "bg-olympus.webp", "picture-cheese.webp", "picture-envelopes.webp", "picture-feast.webp", "picture-garden-path.webp", "picture-gods-among-us.webp", "picture-hearth-doors.webp", "picture-morning-tea.webp", "picture-olympus-post.webp", "picture-provisions.webp", "picture-restoration.webp", "picture-strawberries.webp", "picture-visitor-permit.webp", "portrait-apollo.webp", "portrait-eris.webp", "portrait-hephaestus.webp", "portrait-hermes.webp", "portrait-hestia.webp", "portrait-iris.webp"];
const PREFIX = 'case001-';
const CACHE = PREFIX + BUILD;

function urlFor(f) { return new URL(f, self.registration.scope).href; }

// Fetch every listed file first. Only a plain 200 from this site counts,
// so a host error page is never stored as a file.
async function fetchAll() {
  const got = [];
  for (const f of FILES) {
    const res = await fetch(urlFor(f), { cache: 'reload', credentials: 'same-origin', redirect: 'error' });
    if (!res.ok || res.status !== 200 || res.type !== 'basic') throw new Error('Bad response for ' + f);
    got.push([urlFor(f), res]);
  }
  return got;
}

async function countMissing() {
  if (!(await caches.has(CACHE))) return FILES.length;
  const cache = await caches.open(CACHE);
  let missing = 0;
  for (const f of FILES) { if (!(await cache.match(urlFor(f)))) missing++; }
  return missing;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const got = await fetchAll();           // throws on any failure: this version does not install
    await caches.delete(CACHE);             // start clean, never mix with a partial earlier attempt
    const cache = await caches.open(CACHE);
    try {
      for (const [u, r] of got) await cache.put(u, r);
    } catch (e) {
      await caches.delete(CACHE);
      throw e;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    if (req.mode === 'navigate') {
      const page = await caches.match(urlFor('index.html'), { cacheName: CACHE });
      if (page) return page;
      return fetch(req);
    }
    const hit = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
    if (hit) return hit;
    return fetch(req);
  })());
});

self.addEventListener('message', (event) => {
  const port = event.ports && event.ports[0];
  if (!port) return;
  const type = event.data && event.data.type;
  event.waitUntil((async () => {
    if (type === 'status') {
      port.postMessage({ build: BUILD, total: FILES.length, missing: await countMissing() });
    } else if (type === 'repair') {
      // Refill this version's cache after a storage loss. Existing copies stay until every new copy is in hand.
      try {
        const got = await fetchAll();
        const cache = await caches.open(CACHE);
        for (const [u, r] of got) await cache.put(u, r);
      } catch (e) { /* reported through the missing count */ }
      port.postMessage({ build: BUILD, total: FILES.length, missing: await countMissing() });
    }
  })());
});
