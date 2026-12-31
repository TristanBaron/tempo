// Emplacement des données, commun au serveur et aux commandes.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "./db.js";

export const dataDir = process.env.DATA_DIR || "data";
export function openData(dir = dataDir) {
  mkdirSync(dir, { recursive: true });
  return openDb(join(dir, "tempo.db"));
}
