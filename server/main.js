// Démarrage du serveur.
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { openData } from "./data.js";
import { loadFiles } from "./static.js";

const { PORT = "8080", PUBLIC_URL = `http://localhost:${PORT}`, MENUS_KEY } = process.env;

const db = openData();
const server = http.createServer(createApp({ db, site: loadFiles(fileURLToPath(new URL("../app", import.meta.url))), publicUrl: PUBLIC_URL, menusKey: MENUS_KEY }));
server.listen(Number(PORT), () => console.log(`Tempo écoute sur le port ${PORT}.`));
if (!db.password()) console.log("Aucun mot de passe : lance « node server/cli.js mot-de-passe » dans le conteneur.");

for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 5000).unref(); // Une demande bloquée ne retarde pas l'arrêt.
});
