/* TokLens service worker.
 * Only caches static assets (/assets/*). Pages are NEVER intercepted except to show an
 * offline page when the network really fails — and it can never produce a blank/failed page.
 */
const VERSION = 'toklens-v2';
const SHELL = ['/offline.html', '/favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const OFFLINE_FALLBACK = () => new Response(
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>Offline</title><body style="font-family:system-ui;text-align:center;padding:40px">'
  + '<h1>⚠️</h1><p>No connection · لا يوجد اتصال</p><p><a href="/">Retry · إعادة المحاولة</a></p></body>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Static assets: cache-first (they are versioned with ?v=).
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }))
    );
    return;
  }

  // Pages: straight to the network. Only on a real network failure show the offline page.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(() => caches.match('/offline.html').then((r) => r || OFFLINE_FALLBACK()).catch(OFFLINE_FALLBACK))
    );
  }
});
