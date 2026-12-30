import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../server/db.js";

const memory = t => { const db = openDb(":memory:"); t.after(() => db.close()); return db; };
const op = (id, ...items) => ({ id, items });
const put = (path, data) => ({ type: "put", path, data });
const patch = (path, data) => ({ type: "patch", path, data });
const remove = path => ({ type: "remove", path });
const ask = (db, since, ...ops) => db.sync({ epoch: db.epoch, since, ops });

test("première synchronisation : tout est envoyé", t => {
  const db = memory(t);
  db.write([put("tasks/a", { title: "A" }), put("courses/2027-01-04", { courses: [] })]);
  const r = db.sync({ epoch: null, since: 0, ops: [] });
  assert.equal(r.reset, true);
  assert.equal(r.epoch, db.epoch);
  assert.deepEqual(r.docs.map(d => [d.path, d.data]), [["courses/2027-01-04", { courses: [] }], ["tasks/a", { title: "A" }]]);
  assert.deepEqual(r.results, []);
});
test("un envoi répété n'est appliqué qu'une fois", t => {
  const db = memory(t), create = op("1", put("tasks/a", { n: 1 }));
  assert.deepEqual(ask(db, 0, create).results, [{ id: "1", ok: true }]);
  ask(db, 0, op("2", patch("tasks/a", { n: 2 })));
  assert.deepEqual(ask(db, 0, create).results, [{ id: "1", ok: true }]);
  assert.deepEqual(db.get("tasks/a"), { n: 2 });
});
test("lot refusé : rien n'est écrit, les autres lots passent", t => {
  const db = memory(t);
  const r = ask(db, 0, op("1", put("meals/a", { n: 1 }), put("courses/x", { n: 1 })), op("2", put("tasks/b", { n: 1 })));
  assert.deepEqual(r.results.map(x => [x.id, x.ok]), [["1", false], ["2", true]]);
  assert.equal(typeof r.results[0].error, "string");
  assert.equal(db.get("meals/a"), undefined);
  assert.deepEqual(db.get("tasks/b"), { n: 1 });
});
test("seuls les changements sont renvoyés, suppressions comprises", t => {
  const db = memory(t);
  const { rev } = ask(db, 0, op("1", put("tasks/a", { n: 1 }), put("tasks/b", { n: 1 })));
  assert.deepEqual(ask(db, rev).docs, []);
  const r = ask(db, rev, op("2", remove("tasks/a")));
  assert.equal(r.reset, false);
  assert.deepEqual(r.docs, [{ path: "tasks/a", data: null, rev: r.rev }]);
  assert.ok(r.rev > rev);
  assert.deepEqual(db.sync({ epoch: null, since: 0, ops: [] }).docs.map(d => d.path), ["tasks/b"]);
});
test("supprimé puis modifié ailleurs : reste supprimé ; recréé : revient", t => {
  const db = memory(t);
  ask(db, 0, op("1", put("tasks/a", { n: 1 })), op("2", remove("tasks/a")));
  assert.equal(ask(db, 0, op("3", patch("tasks/a", { n: 2 }))).results[0].ok, true);
  assert.equal(db.get("tasks/a"), undefined);
  ask(db, 0, op("4", put("tasks/a", { n: 3 })));
  assert.deepEqual(db.list("tasks"), [{ n: 3, id: "a" }]);
});
test("modification sans effet : numéro inchangé", t => {
  const db = memory(t), { rev } = ask(db, 0, op("1", put("tasks/a", { n: 1 })));
  assert.equal(ask(db, rev, op("2", patch("tasks/a", { n: 1 })), op("3", remove("tasks/zz"))).rev, rev);
});
test("autre base ou numéro impossible : copie complète, modifications gardées", t => {
  const db = memory(t);
  db.write([put("tasks/a", { n: 1 })]);
  for (const [epoch, since] of [["autre", 1], [db.epoch, 999], [db.epoch, -1], [db.epoch, "1"], [undefined, undefined]]) {
    const r = db.sync({ epoch, since, ops: [op("x" + since + epoch?.length, put("tasks/b", { n: 1 }))] });
    assert.equal(r.reset, true);
    assert.deepEqual(r.docs.map(d => d.path), ["tasks/a", "tasks/b"]);
  }
});
test("accès du client limité", t => {
  const db = memory(t);
  db.write([put("spares/s", { n: 1 }), put("status/courses", { n: 1 })]);
  const no = o => { const [r] = ask(db, 0, o).results; assert.equal(r.ok, false, JSON.stringify(o)); };
  for (const c of ["courses", "status", "spares", "autre", "__proto__"]) no(op("a", put(`${c}/x`, { n: 1 })));
  for (const type of ["patch", "merge"]) no(op("a", { type, path: "spares/s", data: { n: 2 } }));
  no(op("a", remove("status/courses")));
  for (const path of ["tasks", "tasks/", "tasks/a/b", "tasks/é", "tasks/" + "a".repeat(65), "/a", 3, null]) no(op("a", put(path, { n: 1 })));
  for (const data of [null, [], "x", 3, undefined]) no(op("a", put("tasks/a", data)));
  for (const bad of [null, "x", {}, { id: "a" }, { id: "a", items: [] }, { id: "a", items: [null] }, { id: "", items: [put("tasks/a", {})] }, op("a", { type: "drop", path: "tasks/a", data: {} })]) no(bad);
  assert.equal(db.list("tasks").length, 0);
  for (const c of ["tasks", "workouts", "sessions", "meals", "weights", "groceries", "settings"]) assert.equal(ask(db, 0, op("ok-" + c, put(`${c}/2027-01-04_soir`, { n: 1 }))).results[0].ok, true);
  assert.equal(ask(db, 0, op("ok", remove("spares/s"))).results[0].ok, true);
  assert.equal(db.get("spares/s"), undefined);
});
test("document limité à 64 Ko, résultat d'une fusion compris", t => {
  const db = memory(t), half = "é".repeat(20 * 1024);
  assert.equal(ask(db, 0, op("1", put("tasks/a", { a: half }))).results[0].ok, true);
  assert.equal(ask(db, 0, op("2", patch("tasks/a", { b: half }))).results[0].ok, false);
  assert.deepEqual(Object.keys(db.get("tasks/a")), ["a"]);
});
test("écriture du serveur : tout ou rien", t => {
  const db = memory(t);
  assert.throws(() => db.write([put("meals/a", { n: 1 }), put("mauvais chemin", { n: 1 })]));
  assert.equal(db.get("meals/a"), undefined);
});
test("tout est retrouvé après réouverture du fichier", t => {
  const dir = mkdtempSync(join(tmpdir(), "tempo-")), file = join(dir, "tempo.db");
  t.after(() => rmSync(dir, { recursive: true }));
  const first = openDb(file), { epoch } = first, { rev } = ask(first, 0, op("1", put("tasks/a", { t: "é" })));
  first.close();
  const again = openDb(file);
  assert.equal(again.epoch, epoch);
  assert.deepEqual(again.list("tasks"), [{ t: "é", id: "a" }]);
  assert.equal(ask(again, rev, op("1", put("tasks/a", { t: "x" }))).rev, rev);
  again.close();
});
test("mémoire des envois purgée après 400 jours", t => {
  const dir = mkdtempSync(join(tmpdir(), "tempo-")), file = join(dir, "tempo.db"), day = 864e5, start = Date.parse("2027-01-04T10:00:00Z");
  t.after(() => rmSync(dir, { recursive: true }));
  const count = days => { const db = openDb(file, { now: () => new Date(start + days * day) }); ask(db, 0, op("d" + days, put("tasks/a", { days }))); const { n } = db.raw.prepare("SELECT count(*) n FROM applied").get(); db.close(); return n; };
  assert.deepEqual([count(0), count(399), count(401)], [1, 2, 2]);
});
test("une panne n'est pas un refus : elle remonte, et le renvoi réussit", t => {
  const db = memory(t), ops = [op("1", put("tasks/a", { n: 1 })), op("2", put("tasks/b", { n: 1 }))];
  db.raw.exec("CREATE TRIGGER panne BEFORE INSERT ON docs WHEN NEW.path = 'tasks/b' BEGIN SELECT RAISE(ABORT, 'disque'); END");
  assert.throws(() => ask(db, 0, ...ops), /disque/);
  assert.deepEqual([db.get("tasks/a"), db.get("tasks/b")], [{ n: 1 }, undefined]);
  db.raw.exec("DROP TRIGGER panne");
  assert.deepEqual(ask(db, 0, ...ops).results.map(r => r.ok), [true, true]);
  assert.deepEqual(db.get("tasks/b"), { n: 1 });
});
