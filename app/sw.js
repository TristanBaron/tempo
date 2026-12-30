// Garde l'app sur l'appareil pour l'ouvrir sans réseau. Le serveur remplit la version et la liste des fichiers.
const VERSION = "__VERSION__", FILES = __FILES__;
const PREFIX = "tempo-", CACHE = PREFIX + VERSION;

// Tout est rangé, ou rien : un serveur en pleine mise à jour ou un portail Wi-Fi ne doit pas donner une app mélangée.
async function install() {
  const answers = await Promise.all(FILES.map(async url => {
    const r = await fetch(url, { cache: "reload" });
    if (!r.ok || r.headers.get("X-Tempo-Version") !== VERSION) throw new Error("Fichier d'une autre version : " + url);
    return [url, r];
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(answers.map(([url, r]) => cache.put(url, r)));
}
async function clean() {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
}
// Sans skipWaiting : une nouvelle version attend que l'app soit fermée, jamais pendant une saisie.
addEventListener("install", e => e.waitUntil(install()));
addEventListener("activate", e => e.waitUntil(clean()));

addEventListener("fetch", e => {
  const url = new URL(e.request.url), path = url.pathname === "/index.html" ? "/" : url.pathname;
  // Les données ne passent jamais par ici : elles ont leur propre copie, protégée par la connexion.
  if (e.request.method !== "GET" || url.origin !== location.origin || !FILES.includes(path)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(path)).then(r => r ?? fetch(e.request)));
});
