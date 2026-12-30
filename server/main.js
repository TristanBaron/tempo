// Démarrage du serveur.
import http from "node:http";
import { createApp } from "./app.js";

const { PORT = "8080", MENUS_KEY } = process.env;

const server = http.createServer(createApp({ menusKey: MENUS_KEY }));
server.listen(Number(PORT), () => console.log(`Tempo écoute sur le port ${PORT}.`));

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
});
