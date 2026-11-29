'use strict';
// Case 001 service worker. Plan 4.2: whole file list cached in one
// all-or-nothing step, cache first, page loads fall back to index.html,
// a new version waits until the next launch.
const BUILD = "M4-8f4de0d";
const FILES = ["index.html", "tokens.css", "documents.css", "styles.css", "content.js", "art.js", "doc-render.js", "engine.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "atkinson-hyperlegible-latin-400-normal.woff2", "atkinson-hyperlegible-latin-700-normal.woff2", "cinzel-latin-400-normal.woff2", "cinzel-latin-700-normal.woff2", "recap.html", "clip-i2-hestia-cold-hearth.mp4", "clip-i2-hestia-cold-hearth-poster.webp", "clip-ii3-eris-objects.mp4", "clip-ii3-eris-objects-poster.webp", "clip-iv1-hermes-remembered.mp4", "clip-iv1-hermes-remembered-poster.webp", "clip-v2-apollo-broadcast.mp4", "clip-v2-apollo-broadcast-poster.webp", "clip-v6-apollo-impossible.mp4", "clip-v6-apollo-impossible-poster.webp", "clip-v10-hestia-restored.mp4", "clip-v10-hestia-restored-poster.webp", "clip-i8-dionysus-strawberries.mp4", "clip-i8-dionysus-strawberries-poster.webp", "clip-ii2-demeter-bread.mp4", "clip-ii2-demeter-bread-poster.webp", "clip-iii1-hephaestus-chocolate.mp4", "clip-iii1-hephaestus-chocolate-poster.webp", "clip-iii5-hephaestus-yes-no-no.mp4", "clip-iii5-hephaestus-yes-no-no-poster.webp", "clip-iv2-eris-cheese.mp4", "clip-iv2-eris-cheese-poster.webp", "clip-iv9-iris-post-office.mp4", "clip-iv9-iris-post-office-poster.webp", "clip-v7-eris-congrats.mp4", "clip-v7-eris-congrats-poster.webp", "clip-v7-hermes-congrats.mp4", "clip-v7-hermes-congrats-poster.webp", "clip-v7-hephaestus-congrats.mp4", "clip-v7-hephaestus-congrats-poster.webp", "clip-v7-iris-congrats.mp4", "clip-v7-iris-congrats-poster.webp", "clip-v8-hestia-farewell.mp4", "clip-v8-hestia-farewell-poster.webp", "illus-crime-scene.webp", "bg-olympus.webp", "picture-cheese.webp", "picture-envelopes.webp", "picture-feast.webp", "picture-hearth-doors.webp", "picture-morning-tea.webp", "picture-olympus-post.webp", "picture-provisions.webp", "picture-strawberries.webp", "picture-visitor-permit.webp", "portrait-apollo.webp", "portrait-apollo-2.webp", "portrait-demeter.webp", "portrait-eris.webp", "portrait-hephaestus.webp", "portrait-hermes.webp", "portrait-hestia.webp", "portrait-iris.webp"];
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

// Video players ask for byte ranges. Answer them from the cached file (206), so the clips play
// and replay offline (master v1.7 clips).
async function rangeResponse(hit, header) {
  const blob = await hit.blob();
  const size = blob.size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(blob.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': hit.headers.get('Content-Type') || 'video/mp4', 'Content-Length': String(end - start + 1),
    'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes' } });
}

// A page of the app's own (recap.html, in a frame) loads itself; any other page load gets index.html.
const OWN_PAGES = FILES.filter((f) => /\.html$/.test(f) && f !== 'index.html').map(urlFor);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    if (req.mode === 'navigate') {
      const own = OWN_PAGES.indexOf(url.origin + url.pathname) >= 0;
      const page = await caches.match(own ? url.origin + url.pathname : urlFor('index.html'), { cacheName: CACHE });
      if (page) return page;
      return fetch(req);
    }
    const hit = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
    const range = req.headers.get('range');
    if (hit && range) return rangeResponse(hit, range);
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
