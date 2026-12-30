// Emplacement des données, commun au serveur et aux commandes.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "./db.js";

export function openData(dir = process.env.DATA_DIR || "data") {
  mkdirSync(dir, { recursive: true });
  return openDb(join(dir, "tempo.db"));
}
