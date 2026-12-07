/* Sérialis : service worker minimal.
   - Coquille de l'appli (HTML, scripts, styles, polices, icônes) mise en cache : l'appli s'ouvre même hors ligne.
   - JAMAIS de cache des appels /api : les données viennent toujours du serveur.
   - Page : réseau d'abord (pas de version périmée), cache en secours. Fichiers à empreinte (/assets/) : cache d'abord.
   N'est enregistré qu'en contexte sécurisé (HTTPS ou localhost) : voir src/main.tsx. */
const VERSION = "serialis-v2";
const SHELL = ["/", "/manifest.webmanifest", "/logo.svg", "/favicon.svg", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

const offlinePage = () =>
  new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sérialis</title>' +
      '<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#09090b;color:#e4e4e7;font:14px system-ui,sans-serif;text-align:center;padding:24px">' +
      '<div><h1 style="color:#F27D26;font-size:20px">Sérialis est hors ligne</h1><p>Impossible de joindre le serveur. Vérifiez que vous êtes sur le bon réseau, puis réessayez.</p>' +
      '<button onclick="location.reload()" style="padding:10px 18px;border-radius:6px;border:1px solid #F27D26;background:transparent;color:#F27D26;font-size:14px">Réessayer</button></div>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // données : toujours le réseau, jamais de cache

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => { if (res.ok && !res.redirected && new URL(res.url).origin === location.origin) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("/", copy)); } return res; })
        .catch(() => caches.match("/").then((hit) => hit || offlinePage())),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.match(req).then((hit) =>
        hit || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; }),
      ),
    );
  }
});
