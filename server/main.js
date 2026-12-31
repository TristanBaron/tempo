// Démarrage du serveur.
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { applyRestore, createBackups } from "./backup.js";
import { createCourses } from "./courses.js";
import { dataDir, openData } from "./data.js";
import { loadFiles } from "./static.js";

const { PORT = "8080", PUBLIC_URL = `http://localhost:${PORT}`, MENUS_KEY, ICS_URL } = process.env;

if (!["http:", "https:"].includes(URL.parse(PUBLIC_URL)?.protocol)) {
  console.error(`PUBLIC_URL n'est pas une adresse complète : ${JSON.stringify(PUBLIC_URL)}. Écris-la en entier, comme https://tempo.exemple.`);
  process.exit(1);
}
// Avant tout le reste : sinon, un arrêt demandé pendant le démarrage coupe le serveur net.
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 5000).unref(); // Une demande bloquée ne retarde pas l'arrêt.
});
applyRestore(dataDir);
const db = openData(), courses = createCourses({ db, icsUrl: ICS_URL }), backups = createBackups({ db, dir: dataDir });
const server = http.createServer(createApp({ db, courses, site: loadFiles(fileURLToPath(new URL("../app", import.meta.url))), publicUrl: PUBLIC_URL, menusKey: MENUS_KEY }));
server.listen(Number(PORT), () => console.log(`Tempo écoute sur le port ${PORT}.`));
if (PUBLIC_URL.includes("ADRESSE_DE_TEMPO")) console.log("PUBLIC_URL n'est pas remplie : remplace ADRESSE_DE_TEMPO par l'adresse de l'app.");
if (!db.password()) console.log("Aucun mot de passe : lance « node server/cli.js mot-de-passe » dans le conteneur.");
courses.read();
backups.run();
setInterval(() => { courses.read(); backups.run(); }, 15 * 60e3).unref();
