// Un vrai serveur Tempo en mémoire, déjà connecté, pour les tests d'écran.
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "../server/app.js";
import { setPassword } from "../server/auth.js";
import { openDb } from "../server/db.js";
import { loadFiles } from "../server/static.js";

const site = loadFiles(fileURLToPath(new URL("../app", import.meta.url)));

// password : seulement pour les tests de connexion, son calcul est lent.
export async function startServer({ docs = {}, now = () => new Date(), password } = {}) {
  const db = openDb(":memory:"), token = randomBytes(32).toString("base64url");
  if (password) await setPassword(db, password);
  const items = Object.entries(docs).map(([path, data]) => ({ type: "put", path, data }));
  if (items.length) db.write(items);
  db.sessions.touch(createHash("sha256").update(token).digest("hex"), now().getTime());
  let app;
  const server = http.createServer((q, r) => app(q, r)).listen(0);
  await once(server, "listening");
  const url = `http://localhost:${server.address().port}`;
  app = createApp({ db, site, publicUrl: url, secureCookie: false, now });
  return { url, db, cookie: { name: "tempo", value: token, url, httpOnly: true, sameSite: "Strict" }, close() { server.closeAllConnections(); server.close(); db.close(); } };
}
