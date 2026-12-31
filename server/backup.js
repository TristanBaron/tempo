// Copie de la base chaque nuit, et retour à une copie au redémarrage.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addDays, parisParts } from "../app/js/dates.js";

const KEPT = 14, HOUR = "03:00"; // À Paris.
const COPY = /^tempo-\d{4}-\d\d-\d\d\.db$/;
const folder = dir => join(dir, "sauvegardes"), waiting = dir => join(dir, "a-restaurer.db"), current = dir => join(dir, "tempo.db");

const open = (file, options = {}, work) => { const raw = new DatabaseSync(file, options); try { return work(raw); } finally { raw.close(); } };
// Copie entière et autonome, même pendant que l'app écrit. Le nom définitif n'apparaît qu'une fois la copie finie.
function copyTo(raw, file) {
  const temporary = file + ".tmp";
  rmSync(temporary, { force: true });
  try { raw.prepare("VACUUM INTO ?").run(temporary); renameSync(temporary, file); }
  finally { rmSync(temporary, { force: true }); }
}
export function listCopies(dir) {
  try { return readdirSync(folder(dir)).filter(f => f.endsWith(".db")).sort(); } catch { return []; }
}

export function createBackups({ db, dir, now = () => new Date(), log = console.log }) {
  let failed = false;
  return {
    // À appeler souvent : ne fait rien si la copie du jour existe, ou s'il est trop tôt et que celle de la veille est là.
    run() {
      const { date, time } = parisParts(now()), copies = listCopies(dir), has = day => copies.includes(`tempo-${day}.db`);
      if (has(date) || (time < HOUR && has(addDays(date, -1)))) return;
      try {
        mkdirSync(folder(dir), { recursive: true, mode: 0o700 });
        copyTo(db.raw, join(folder(dir), `tempo-${date}.db`));
        for (const old of listCopies(dir).filter(f => COPY.test(f)).slice(0, -KEPT)) rmSync(join(folder(dir), old));
        log(`Sauvegarde faite : tempo-${date}.db`);
        failed = false;
      } catch (e) {
        if (!failed) log(`Sauvegarde impossible (${e.message}). Nouvel essai toutes les 15 minutes.`);
        failed = true;
      }
    },
  };
}

function check(raw) {
  if (raw.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("abîmée");
  for (const columns of ["path, data, rev FROM docs", "id, at FROM applied", "hash, last_used FROM sessions"]) raw.prepare(`SELECT ${columns} LIMIT 1`).get();
  if (raw.prepare("SELECT count(*) AS n FROM meta WHERE key IN ('epoch', 'rev')").get().n !== 2) throw new Error("incomplète");
}

// Contrôle la copie et la met de côté : l'app s'en sert encore, l'échange attend le redémarrage.
export function prepareRestore(dir, name) {
  const file = basename(name) === name ? join(folder(dir), name) : name;
  if (!existsSync(file)) throw new Error(`Copie introuvable : ${name}`);
  try { open(file, { readOnly: true }, raw => { check(raw); copyTo(raw, waiting(dir)); }); }
  catch (e) { throw new Error(`Ce fichier n'est pas une copie de Tempo en bon état : ${name}`, { cause: e }); }
}

// Avant d'ouvrir la base. Le mot de passe et les appareils connectés restent ceux d'aujourd'hui :
// revenir en arrière ne doit pas rouvrir l'app à un appareil déconnecté depuis.
export function applyRestore(dir, { now = () => new Date(), log = console.log } = {}) {
  const next = waiting(dir), old = current(dir);
  if (!existsSync(next)) return false;
  let access = null;
  if (existsSync(old)) try {
    access = open(old, {}, raw => {
      raw.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      return { password: raw.prepare("SELECT value FROM meta WHERE key = 'password'").get()?.value, sessions: raw.prepare("SELECT hash, last_used FROM sessions").all() };
    });
  } catch { log("Base actuelle illisible : le mot de passe de la copie est repris."); }
  try {
    open(next, {}, raw => {
      check(raw);
      raw.exec("BEGIN");
      raw.prepare("UPDATE meta SET value = ? WHERE key = 'epoch'").run(randomUUID()); // Les appareils rechargent tout.
      if (access?.password) {
        raw.prepare("INSERT INTO meta VALUES ('password', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(access.password);
        raw.exec("DELETE FROM sessions");
        for (const s of access.sessions) raw.prepare("INSERT INTO sessions VALUES (?, ?)").run(s.hash, s.last_used);
      }
      raw.exec("COMMIT");
    });
  } catch {
    for (const end of ["", "-wal", "-shm", "-journal"]) rmSync(next + end, { force: true });
    log("Restauration abandonnée : la copie préparée est abîmée. Rien n'a changé.");
    return false;
  }
  const { date, time } = parisParts(now()), kept = join(folder(dir), `avant-restauration-${date}-${time.replace(":", "")}.db`);
  mkdirSync(folder(dir), { recursive: true, mode: 0o700 });
  for (const end of ["", "-wal", "-shm"]) if (existsSync(old + end)) renameSync(old + end, kept + end);
  renameSync(next, old);
  log("Restauration faite. L'ancienne base est gardée dans le dossier sauvegardes.");
  return true;
}
