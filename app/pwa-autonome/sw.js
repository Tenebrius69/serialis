/* Sérialis autonome : service worker (modèle ; le build remplace VERSION et PRECACHE, voir vite.autonome.config.ts).
   - Coquille et fichiers à empreinte mis en cache à l'installation : l'appli s'ouvre hors ligne.
   - ignoreVary : le serveur répond « Vary: Origin », or un script de module envoie un en-tête Origin que la requête de précache n'avait pas.
   - Navigation : réseau d'abord, cache en secours. Fichiers du site : cache d'abord.
   - JAMAIS de cache pour une autre origine (Plex, plex.tv, TVMaze, AniList, affiches) : on ne les intercepte même pas.
   - Mise à jour : le nouveau script reste « en attente » jusqu'au message SKIP_WAITING envoyé par le bandeau (aucun rechargement forcé). */
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;
const CACHE = "serialis-autonome-" + VERSION;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k.startsWith("serialis-autonome-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).catch(() => caches.open(CACHE).then((c) => c.match("./index.html", { ignoreVary: true }))).then((r) => r || new Response("Hors ligne", { status: 503 })),
    );
    return;
  }
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === "basic" && url.pathname.includes("/assets/")) c.put(req, res.clone());
      return res;
    }))),
  );
});
