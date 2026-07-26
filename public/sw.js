/*
 * Offline shell.
 *
 * The whole product is a pure client-side calculation, so once the shell is
 * cached the app works with no network at all — which is the state you are
 * often in at an airport.
 *
 * Strategy: network-first for navigations (so a deploy is picked up),
 * cache-first for hashed build assets (which are immutable by name).
 */

const CACHE = 'ftb-v3';
// The world airport list is precached too: 98 KB gzipped buys the long tail
// of 3,271 airports offline, which is the difference between "we don't know
// your airport" and an answer.
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/airports-world.json'];

/**
 * Precache the hashed build assets too.
 *
 * Without this the app is only offline-capable from the SECOND visit: on the
 * first load the worker registers after the document has already pulled its
 * JS and CSS, so those requests never pass through the fetch handler. The
 * shell would then be cached without the bundles it needs — an offline visit
 * renders a blank page.
 *
 * Asset filenames are content-hashed and change every build, so they can't be
 * hard-coded here. Reading them out of index.html at install time keeps this
 * correct with no build step.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);

  try {
    const html = await fetch('/index.html', { cache: 'reload' }).then((r) => r.text());
    const assets = [...html.matchAll(/\/assets\/[A-Za-z0-9._-]+\.(?:js|css)/g)].map((m) => m[0]);
    if (assets.length) await cache.addAll([...new Set(assets)]);
  } catch {
    // A failed asset precache must not block installation — the fetch handler
    // still populates the cache on later navigations.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: try the network, fall back to the cached shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() =>
          caches.match('/index.html').then((cached) => cached ?? Response.error()),
        ),
    );
    return;
  }

  // Build assets are content-hashed: serve from cache, populate on miss.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached ?? Response.error());
    }),
  );
});
