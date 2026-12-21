// Offline-Cache für die App-Hülle des Cardmarket-Scanners (Netzwerk zuerst). Eigener Bereich: nur Ordner cm/.
const C = 'cmscan-v11';
const SHELL = ['./', './index.html', './style.css', './app.js', './erkennung.js', './i18n.js', './kamera.js', './bildhash.js', './kartenrand.js', './sammlung.js', './bildscan.js', './preis.js', './bildsuche.worker.js', './manifest.webmanifest', './icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const net = e.request.mode === 'navigate' ? fetch(e.request) : fetch(e.request.url, { cache: 'no-cache' });
  e.respondWith(net.then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
