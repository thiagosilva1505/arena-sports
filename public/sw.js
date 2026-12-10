// Service worker do Arena Sports.
// Só guarda os arquivos do próprio site (casca do app). Chamadas à API, fontes e
// imagens de terceiros passam direto para a rede, então placares e notícias
// nunca ficam presos em cache pelo service worker.
const CACHE = "arena-shell-v2";
const SHELL = [
  "./",
  "index.html",
  "style.css",
  "script.js",
  "api-config.js",
  "arena-sports-mark.png",
  "favicon.png",
  "icon-192.png",
  "manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro (sempre a versão mais nova); cache só quando estiver offline.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request, { cache: "no-cache" })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) =>
          cached || (request.mode === "navigate" ? caches.match("index.html") : Response.error())
        )
      )
  );
});
