const key = "krikbuzz-score-v1";
const paths = ["/offline.html", "/offline.js", "/mark.svg", "/app.webmanifest"];
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(key).then((c) => c.addAll(paths))),
);
self.addEventListener("fetch", (event) => {
  const r = event.request,
    url = new URL(r.url);
  if (r.method !== "GET" || url.origin !== location.origin) return;
  if (r.mode === "navigate" && url.pathname === "/")
    event.respondWith(fetch(r).catch(() => caches.match("/offline.html")));
  else if (paths.includes(url.pathname))
    event.respondWith(caches.match(r).then((hit) => hit || fetch(r)));
});
