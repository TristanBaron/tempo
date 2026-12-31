// Un vrai serveur Tempo en mémoire, déjà connecté, pour les tests d'écran.
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "../server/app.js";
import { setPassword } from "../server/auth.js";
import { openDb } from "../server/db.js";
import { loadFiles } from "../server/static.js";

export const site = loadFiles(fileURLToPath(new URL("../app", import.meta.url)));

// Un navigateur qui ne répond plus fait échouer le test, avec sa dernière étape, au lieu de tout bloquer.
export async function limited(name, work, ms = 60e3) {
  let step = "démarrage", timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`Bloqué (${name}) : ${step}`)), ms); });
  try { return await Promise.race([work(text => { step = text; }), late]); } finally { clearTimeout(timer); }
}

// password : seulement pour les tests de connexion, son calcul est lent.
export async function startServer({ docs = {}, now = () => new Date(), password, courses } = {}) {
  const db = openDb(":memory:"), token = randomBytes(32).toString("base64url");
  if (password) await setPassword(db, password);
  const items = Object.entries(docs).map(([path, data]) => ({ type: "put", path, data }));
  if (items.length) db.write(items);
  db.sessions.touch(createHash("sha256").update(token).digest("hex"), now().getTime());
  let app, down = false;
  const server = http.createServer((q, r) => (down ? q.socket.destroy() : app(q, r))).listen(0);
  await once(server, "listening");
  const url = `http://localhost:${server.address().port}`;
  // Change les fichiers servis, comme après une mise à jour, ou l'adresse réglée. Un refus voulu ne remplit pas la sortie des tests.
  const use = (files = site, publicUrl = url) => { app = createApp({ db, site: files, publicUrl, secureCookie: false, now, courses, ...(publicUrl !== url && { log() {} }) }); };
  use();
  return { url, db, use, stop(value) { down = value; if (value) server.closeAllConnections(); }, cookie: { name: "tempo", value: token, url, httpOnly: true, sameSite: "Strict" }, close() { server.closeAllConnections(); server.close(); db.close(); } };
}
