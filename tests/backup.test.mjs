import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyRestore, createBackups, prepareRestore } from "../server/backup.js";
import { openData } from "../server/data.js";

const put = (path, data) => ({ type: "put", path, data }), NIGHT = "2027-01-05T02:30:00Z"; // 3 h 30 à Paris
const opened = new Map(); // Les bases d'un test se ferment avant l'effacement de son dossier.
const folder = t => { const dir = mkdtempSync(join(tmpdir(), "tempo-")); opened.set(dir, []); t.after(() => { opened.get(dir).forEach(end => end()); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }); return dir; };
const list = dir => readdirSync(join(dir, "sauvegardes")).sort();
const read = (file, sql) => { const raw = new DatabaseSync(file, { readOnly: true }); try { return raw.prepare(sql).all(); } finally { raw.close(); } };
const ok = file => assert.equal(read(file, "PRAGMA integrity_check")[0].integrity_check, "ok");
function open(dir) { const db = openData(dir); let closed = false; const end = () => { if (!closed) db.close(); closed = true; }; opened.get(dir).push(end); return Object.assign(db, { end }); }
// Une base avec une tâche, sa copie de la nuit, puis un changement fait après.
function scene(t) {
  const dir = folder(t), db = open(dir); db.write([put("tasks/a", { title: "avant" })]);
  createBackups({ db, dir, now: () => new Date(NIGHT), log() {} }).run();
  db.write([put("tasks/a", { title: "après" }), put("tasks/b", { title: "nouvelle" })]);
  return { dir, db, copy: "tempo-2027-01-05.db" };
}

test("copie de la nuit : complète, lisible seule, et l'app continue d'écrire", t => {
  const { dir, db, copy } = scene(t), file = join(dir, "sauvegardes", copy);
  assert.deepEqual(list(dir), [copy]); ok(file);
  assert.deepEqual(read(file, "SELECT path, data FROM docs").map(r => ({ ...r })), [{ path: "tasks/a", data: '{"title":"avant"}' }]);
  assert.equal(db.get("tasks/b").title, "nouvelle");
});
test("une copie par jour, après 3 h à Paris, ou dès que possible si elle a manqué", t => {
  const dir = folder(t), db = open(dir); let at;
  const { run } = createBackups({ db, dir, now: () => new Date(at), log() {} });
  for (const [time, expected] of [["2027-01-05T10:00:00Z", 1], ["2027-01-05T22:59:00Z", 1], ["2027-01-05T23:30:00Z", 1], ["2027-01-06T01:59:00Z", 1], ["2027-01-06T02:00:00Z", 2], ["2027-01-06T12:00:00Z", 2], ["2027-01-08T23:30:00Z", 3]]) {
    at = time; run(); assert.equal(list(dir).length, expected, time);
  }
  assert.deepEqual(list(dir), ["tempo-2027-01-05.db", "tempo-2027-01-06.db", "tempo-2027-01-09.db"]);
});
test("14 copies gardées, les plus récentes, sans toucher aux autres fichiers", t => {
  const dir = folder(t), db = open(dir); mkdirSync(join(dir, "sauvegardes")); let day = 0;
  for (const f of ["avant-restauration-2026-01-01-0300.db", "notes.txt"]) writeFileSync(join(dir, "sauvegardes", f), "x");
  const { run } = createBackups({ db, dir, now: () => new Date(Date.parse(NIGHT) + day * 864e5), log() {} });
  for (; day < 16; day++) run();
  const copies = list(dir).filter(f => f.startsWith("tempo-"));
  assert.deepEqual([copies.length, copies[0], copies.at(-1)], [14, "tempo-2027-01-07.db", "tempo-2027-01-20.db"]);
  assert.equal(list(dir).length, 16);
});
test("copie impossible : dit une fois, rien d'abîmé, puis reprise", t => {
  const dir = folder(t), db = open(dir), logs = [], blocked = join(dir, "sauvegardes"); writeFileSync(blocked, "");
  const { run } = createBackups({ db, dir, now: () => new Date(NIGHT), log: l => logs.push(l) });
  run(); run();
  assert.equal(logs.length, 1); assert.match(logs[0], /^Sauvegarde impossible/);
  rmSync(blocked); run();
  assert.deepEqual(list(dir), ["tempo-2027-01-05.db"]); assert.match(logs[1], /Sauvegarde faite/);
});
test("reste d'une copie interrompue : remplacé", t => {
  const dir = folder(t), db = open(dir); mkdirSync(join(dir, "sauvegardes")); writeFileSync(join(dir, "sauvegardes", "tempo-2027-01-05.db.tmp"), "coupé");
  createBackups({ db, dir, now: () => new Date(NIGHT), log() {} }).run();
  assert.deepEqual(list(dir), ["tempo-2027-01-05.db"]); ok(join(dir, "sauvegardes", "tempo-2027-01-05.db"));
});

test("restauration : rien ne change avant le redémarrage, puis les données reviennent et l'ancienne base est gardée", t => {
  const { dir, db, copy } = scene(t), epoch = db.epoch;
  prepareRestore(dir, copy);
  assert.equal(db.get("tasks/a").title, "après"); db.end();
  assert.equal(applyRestore(dir, { now: () => new Date("2027-01-05T09:05:00Z"), log() {} }), true);
  const back = open(dir);
  assert.equal(back.get("tasks/a").title, "avant"); assert.equal(back.get("tasks/b"), undefined); assert.notEqual(back.epoch, epoch);
  assert.deepEqual(list(dir), ["avant-restauration-2027-01-05-1005.db", copy]);
  assert.equal(read(join(dir, "sauvegardes", "avant-restauration-2027-01-05-1005.db"), "SELECT count(*) n FROM docs WHERE path LIKE 'tasks/%'")[0].n, 2);
  back.end(); assert.equal(applyRestore(dir, { log() {} }), false); // une seule fois
});
test("restauration : un appareil recharge tout et sa modification en attente passe", t => {
  const { dir, db, copy } = scene(t), seen = db.sync({ since: 0, ops: [] });
  prepareRestore(dir, copy); db.end(); applyRestore(dir, { log() {} });
  const r = open(dir).sync({ epoch: seen.epoch, since: seen.rev, ops: [{ id: "attente", items: [put("tasks/c", { title: "hors ligne" })] }] });
  assert.deepEqual([r.reset, r.results[0].ok, r.docs.map(d => d.path)], [true, true, ["tasks/a", "tasks/c"]]);
});
test("restauration : mot de passe et appareils déconnectés restent ceux d'aujourd'hui", t => {
  const dir = folder(t), db = open(dir); db.setPassword("ancien"); db.sessions.touch("perdu", 1);
  createBackups({ db, dir, now: () => new Date(NIGHT), log() {} }).run();
  db.setPassword("nouveau"); db.sessions.touch("actuel", 2);
  prepareRestore(dir, "tempo-2027-01-05.db"); db.end(); applyRestore(dir, { log() {} });
  const back = open(dir);
  assert.deepEqual([back.password(), back.sessions.lastUsed("perdu"), back.sessions.lastUsed("actuel")], ["nouveau", undefined, 2]);
});
test("restauration sur une base abîmée ou disparue : la copie sert, avec son mot de passe", t => {
  for (const broken of [true, false]) {
    const { dir, db, copy } = scene(t); db.setPassword("mdp");
    rmSync(join(dir, "sauvegardes", copy)); createBackups({ db, dir, now: () => new Date(NIGHT), log() {} }).run();
    prepareRestore(dir, copy); db.end();
    if (broken) writeFileSync(join(dir, "tempo.db"), "n'importe quoi".repeat(1000)); else rmSync(join(dir, "tempo.db"));
    assert.equal(applyRestore(dir, { log() {} }), true);
    const back = open(dir); assert.equal(back.password(), "mdp"); assert.equal(back.get("tasks/b").title, "nouvelle");
    assert.equal(list(dir).some(f => f.startsWith("avant-restauration")), broken); back.end();
  }
});
test("fichier abîmé, étranger ou absent : refusé, rien n'est préparé", t => {
  const { dir, copy } = scene(t), bad = name => join(dir, "sauvegardes", name), whole = readFileSync(bad(copy));
  writeFileSync(bad("texte.db"), "bonjour"); writeFileSync(bad("vide.db"), ""); writeFileSync(bad("coupe.db"), whole.subarray(0, whole.length / 2));
  const other = new DatabaseSync(bad("autre.db")); other.exec("CREATE TABLE x (y)"); other.close();
  for (const name of ["texte.db", "vide.db", "coupe.db", "autre.db"]) assert.throws(() => prepareRestore(dir, name), /n'est pas une copie de Tempo en bon état/, name);
  for (const name of ["absent.db", "../rien.db"]) assert.throws(() => prepareRestore(dir, name), /introuvable/);
  assert.equal(existsSync(join(dir, "a-restaurer.db")), false);
});
test("copie préparée puis abîmée : la base actuelle reste, et le journal le dit", t => {
  const { dir, db } = scene(t), logs = []; db.end(); writeFileSync(join(dir, "a-restaurer.db"), "abîmé");
  assert.equal(applyRestore(dir, { log: l => logs.push(l) }), false);
  assert.match(logs[0], /Restauration abandonnée/); assert.equal(open(dir).get("tasks/a").title, "après"); assert.equal(existsSync(join(dir, "a-restaurer.db")), false);
});
test("une base copiée à la main, encore avec son journal, se restaure aussi", t => {
  const { dir, db } = scene(t), other = folder(t);
  for (const end of ["", "-wal"]) copyFileSync(join(dir, "tempo.db" + end), join(other, "tempo.db" + end));
  prepareRestore(dir, join(other, "tempo.db")); db.end(); applyRestore(dir, { log() {} });
  assert.equal(open(dir).get("tasks/b").title, "nouvelle");
});
test("le vrai serveur applique la restauration et fait la copie du jour au démarrage", async t => {
  const { dir, db, copy } = scene(t); prepareRestore(dir, copy); db.end();
  const p = spawn(process.execPath, [fileURLToPath(new URL("../server/main.js", import.meta.url))], { env: { ...process.env, DATA_DIR: dir, PORT: "0", ICS_URL: "" } }), closed = once(p, "close"); let text = "";
  p.stdout.setEncoding("utf8").on("data", d => (text += d));
  while (!/Sauvegarde/.test(text)) await once(p.stdout, "data");
  p.kill(); await closed;
  assert.match(text, /Restauration faite[^]*Sauvegarde faite/);
  assert.equal(open(dir).get("tasks/a").title, "avant"); assert.equal(list(dir).length, 3);
});
test("commandes : liste, restauration et refus", t => {
  const { dir, db, copy } = scene(t); db.end();
  const cli = (...args) => { const r = spawnSync(process.execPath, [fileURLToPath(new URL("../server/cli.js", import.meta.url)), ...args], { env: { ...process.env, DATA_DIR: dir }, encoding: "utf8" }); return { code: r.status, text: r.stdout + r.stderr }; };
  assert.match(cli("sauvegardes").text, new RegExp(copy));
  assert.deepEqual([cli("restaurer").code, cli("restaurer", "rien.db").code], [1, 1]); assert.match(cli("restaurer").text, new RegExp(copy));
  const done = cli("restaurer", copy); assert.equal(done.code, 0); assert.match(done.text, /[Rr]edémarre/); assert.ok(existsSync(join(dir, "a-restaurer.db")));
});
