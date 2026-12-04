// Scan Facile works offline: every file is kept on the phone after the first visit.
// Change CACHE (scanfacile-v1 -> v2...) whenever any file changes, and list new files in FILES.
const CACHE = "scanfacile-v3";
const FILES = [
  "./", "index.html", "manifest.webmanifest",
  "css/app.css", "js/engine.js", "js/app.js",
  "fonts/atkinson-400.woff2", "fonts/atkinson-700.woff2",
  "icons/icon.svg", "icons/favicon-32.png", "icons/apple-touch-icon.png",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // Other apps share this web address: only remove this app's old caches.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("scanfacile-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
