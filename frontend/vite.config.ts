import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';

/**
 * Writes sw.js at build time with the exact list of built files, so the whole
 * app works offline after the first visit. No extra library needed.
 */
function serviceWorker(): Plugin {
  return {
    name: 'expo-cards-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const icons = readdirSync('public/icons').map((f) => 'icons/' + f);
      const assets = ['./', 'index.html', 'config.js', 'manifest.webmanifest', ...icons, ...built];
      const version = createHash('sha1').update(built.join('|') + Date.now()).digest('hex').slice(0, 10);
      const source = `/* Expo Cards service worker (generated) */
const CACHE = 'expo-cards-${version}';
const ASSETS = ${JSON.stringify(assets)};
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
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [preact(), serviceWorker()],
  build: { target: 'es2020', sourcemap: false }
});
