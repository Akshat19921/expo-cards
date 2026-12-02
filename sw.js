/* Expo Cards service worker (generated) */
const CACHE = 'expo-cards-ee39684a59';
const ASSETS = ["./","index.html","config.js","manifest.webmanifest","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","assets/icon-512-DNFEZgdD.png","assets/index-mEErqCwp.css","assets/index-BqJkbEYp.js"];
const scopeUrl = (p) => new URL(p, self.registration.scope).href;
// ignoreVary: hosts may send "Vary: Origin"; module scripts carry an Origin header, so a strict match would miss.
const OPTS = { ignoreVary: true };

self.addEventListener('install', (e) => {
  // No skipWaiting here: a new version waits until the user taps "refresh" (or reopens the app),
  // so an open page never mixes old and new files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map(scopeUrl))));
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('expo-cards-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API calls go straight to Google
  if (url.pathname.endsWith('/config.js')) {
    // Network first so a new API address is picked up; cached copy when offline.
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(scopeUrl('config.js'), copy));
      return res;
    }).catch(() => caches.match(scopeUrl('config.js'), OPTS)));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(caches.match(scopeUrl('index.html'), OPTS).then((hit) => hit || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, OPTS).then((hit) => hit || fetch(req)));
});
