// Offline shell for Guide Tones. Bump CACHE when you ship changes.
const CACHE = 'guide-tones-v1';

// Paths are relative so this works from a GitHub Pages subpath.
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/app.js',
  './src/theory.js',
  './src/style.css',
  './src/songs.json',
  './icon-192.png',
  './icon-512.png',
];

// Vendor + fonts live on other origins; cache them opportunistically so the
// app still renders and plays when offline.
const RUNTIME = [
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'tonejs.github.io',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // addAll rejects the whole batch on one 404, which would leave the app
      // with no cache at all; add individually and tolerate misses.
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const cacheable = sameOrigin || RUNTIME.some((h) => url.hostname.endsWith(h));
  if (!cacheable) return;

  // Network first so a redeploy is picked up, falling back to cache offline.
  e.respondWith(
    fetch(request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
  );
});
