// Seul accès à SQLite. Chaque lot est écrit en entier ou pas du tout, et reçoit un numéro croissant.
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { applyOp, isObject } from "../app/js/ops.js";

const MAX_DOC = 64 * 1024;
const MEMORY = 400 * 864e5; // Durée pendant laquelle un envoi répété est reconnu.
const PATH = /^[a-z]+\/[\w-]{1,64}$/;
const ID = /^[\w-]{1,64}$/;
const TYPES = new Set(["put", "patch", "merge", "remove"]);
const OPEN = new Set(["tasks", "workouts", "sessions", "meals", "weights", "groceries", "settings"]);

class Refused extends Error {}

function checkItem(item) {
  if (!isObject(item) || !TYPES.has(item.type)) throw new Refused("Modification inconnue.");
  if (typeof item.path !== "string" || !PATH.test(item.path)) throw new Refused("Chemin invalide.");
  if (item.type !== "remove" && !isObject(item.data)) throw new Refused("Contenu invalide.");
}
// Les cours et leur état viennent du serveur ; un plat de remplacement peut seulement être retiré.
function checkAccess({ type, path }) {
  const collection = path.split("/")[0];
  if (!OPEN.has(collection) && !(collection === "spares" && type === "remove")) throw new Refused("Modification interdite.");
}

export function openDb(file, { now = () => new Date() } = {}) {
  const raw = new DatabaseSync(file);
  raw.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, data TEXT, rev INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS docs_rev ON docs (rev);
    CREATE TABLE IF NOT EXISTS applied (id TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, last_used INTEGER NOT NULL) STRICT;
  `);
  raw.prepare("INSERT OR IGNORE INTO meta VALUES ('epoch', ?), ('rev', '0')").run(randomUUID());
  raw.prepare("DELETE FROM applied WHERE at < ?").run(now().getTime() - MEMORY);

  const sql = {
    get: raw.prepare("SELECT data FROM docs WHERE path = ?"),
    list: raw.prepare("SELECT path, data FROM docs WHERE path >= ? AND path < ? AND data IS NOT NULL ORDER BY path"),
    all: raw.prepare("SELECT path, data, rev FROM docs WHERE data IS NOT NULL ORDER BY path"),
    since: raw.prepare("SELECT path, data, rev FROM docs WHERE rev > ? ORDER BY path"),
    save: raw.prepare("INSERT INTO docs VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET data = excluded.data, rev = excluded.rev"),
    meta: raw.prepare("SELECT value FROM meta WHERE key = ?"),
    setRev: raw.prepare("UPDATE meta SET value = ? WHERE key = 'rev'"),
    seen: raw.prepare("SELECT 1 FROM applied WHERE id = ?"),
    remember: raw.prepare("INSERT INTO applied VALUES (?, ?)"),
    setMeta: raw.prepare("INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value"),
    session: raw.prepare("SELECT last_used FROM sessions WHERE hash = ?"),
    touch: raw.prepare("INSERT INTO sessions VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET last_used = excluded.last_used"),
    endSession: raw.prepare("DELETE FROM sessions WHERE hash = ?"),
    endOld: raw.prepare("DELETE FROM sessions WHERE last_used < ?"),
  };
  const epoch = sql.meta.get("epoch").value;
  const readRev = () => Number(sql.meta.get("rev").value);
  const get = path => { const data = sql.get.get(path)?.data; return data ? JSON.parse(data) : undefined; };

  function transaction(work, mode = "IMMEDIATE") {
    raw.exec("BEGIN " + mode);
    try { const result = work(); raw.exec("COMMIT"); return result; }
    catch (e) { if (raw.isTransaction) raw.exec("ROLLBACK"); throw e; }
  }
  function apply(op, limit = Infinity) {
    const changed = applyOp(get, op);
    if (!changed.size) return;
    const rev = readRev() + 1;
    for (const [path, doc] of changed) {
      const data = doc === undefined ? null : JSON.stringify(doc);
      if (data && Buffer.byteLength(data) > limit) throw new Refused("Élément trop volumineux.");
      sql.save.run(path, data, rev);
    }
    sql.setRev.run(String(rev));
  }
  function receive(op) {
    const id = typeof op?.id === "string" ? op.id : null;
    try {
      if (!id || !ID.test(id) || !Array.isArray(op.items) || !op.items.length) throw new Refused("Envoi invalide.");
      for (const item of op.items) { checkItem(item); checkAccess(item); }
      transaction(() => {
        if (sql.seen.get(id)) return;
        apply(op, MAX_DOC);
        sql.remember.run(id, now().getTime());
      });
      return { id, ok: true };
    } catch (e) {
      if (!(e instanceof Refused)) throw e; // Une panne n'est pas un refus : le client doit garder sa modification.
      return { id, ok: false, error: e.message };
    }
  }

  return {
    raw, epoch, get,
    list: collection => sql.list.all(collection + "/", collection + "0").map(r => ({ ...JSON.parse(r.data), id: r.path.slice(collection.length + 1) })),
    // Écriture par le serveur lui-même, en un seul lot.
    write(items) {
      items.forEach(checkItem);
      transaction(() => apply({ items }));
    },
    // Contrôle et écriture d'un envoi dans la même transaction. false : cet envoi était déjà enregistré.
    once: (id, work) => transaction(() => {
      if (sql.seen.get(id)) return false;
      const items = work();
      items.forEach(checkItem);
      apply({ items });
      sql.remember.run(id, now().getTime());
      return true;
    }),
    sync({ epoch: known, since, ops }) {
      const results = ops.map(receive);
      return transaction(() => {
        const rev = readRev(), reset = known !== epoch || !Number.isInteger(since) || since < 0 || since > rev;
        const docs = (reset ? sql.all.all() : sql.since.all(since)).map(d => ({ path: d.path, data: d.data && JSON.parse(d.data), rev: d.rev }));
        return { epoch, rev, reset, docs, results };
      }, "DEFERRED");
    },
    password: () => sql.meta.get("password")?.value,
    // Changer le mot de passe déconnecte tous les appareils.
    setPassword: value => transaction(() => { sql.setMeta.run("password", value); raw.exec("DELETE FROM sessions"); }),
    sessions: {
      lastUsed: hash => sql.session.get(hash)?.last_used,
      touch: (hash, at) => { sql.touch.run(hash, at); },
      end: hash => { sql.endSession.run(hash); },
      endBefore: at => { sql.endOld.run(at); },
      endAll: () => raw.exec("DELETE FROM sessions"),
    },
    close: () => raw.close(),
  };
}
