// Network-first so program and app updates arrive when online; cache keeps it working offline.
const CACHE = "flyfightwin-v26";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "src/app.css", "src/app.js", "src/live.js", "src/targets.js", "src/progress.js", "src/sync.js",
  "src/model.js", "src/program.js", "src/calculations.js", "src/running.js", "src/rts.js",
  "data/program.json", "data/blocks.json", "data/block2.json", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" }) // revalidate past the 10-minute Pages HTTP cache
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))),
  );
});
