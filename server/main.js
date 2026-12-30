// Démarrage du serveur.
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createCourses } from "./courses.js";
import { openData } from "./data.js";
import { loadFiles } from "./static.js";

const { PORT = "8080", PUBLIC_URL = `http://localhost:${PORT}`, MENUS_KEY, ICS_URL } = process.env;

const db = openData(), courses = createCourses({ db, icsUrl: ICS_URL });
const server = http.createServer(createApp({ db, courses, site: loadFiles(fileURLToPath(new URL("../app", import.meta.url))), publicUrl: PUBLIC_URL, menusKey: MENUS_KEY }));
server.listen(Number(PORT), () => console.log(`Tempo écoute sur le port ${PORT}.`));
if (!db.password()) console.log("Aucun mot de passe : lance « node server/cli.js mot-de-passe » dans le conteneur.");
courses.read();
setInterval(courses.read, 15 * 60e3).unref();

for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 5000).unref(); // Une demande bloquée ne retarde pas l'arrêt.
});
