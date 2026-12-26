// Offline support: the app shell is cached; data.json is fetched fresh when online and falls back to the last copy.
const V = 'pd-v27';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/selawik-400.woff2', 'fonts/selawik-600.woff2', 'fonts/selawik-700.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // network first for the data and the page itself, so updates show up at once; cache when offline
  if (u.pathname.endsWith('/data.json') || e.request.mode === 'navigate' || /\.(js|css)$/.test(u.pathname)) {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(ca => ca.put(u.pathname.endsWith('/data.json') ? new Request(u.origin + u.pathname) : e.request, c)); } return r; })
      .catch(() => caches.match(u.pathname.endsWith('/data.json') ? new Request(u.origin + u.pathname) : e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
