import test from "node:test";
import assert from "node:assert/strict";
import { memoryLocal } from "../app/js/local.js";
import { httpSend, openStore } from "../app/js/store.js";
import { openDb } from "../server/db.js";

const copy = v => JSON.parse(JSON.stringify(v));
const NOW = new Date("2027-01-04T07:00:00Z");
function server(t) { const db = openDb(":memory:"); t.after(() => db.close()); return db; }
// Un appareil relié à une vraie base. net.fail : code d'erreur ; net.lose : réponse perdue après application.
async function device(db, { local = memoryLocal(), ...options } = {}) {
  const net = { fail: null, lose: false, sent: [], during: null }, refused = [], statuses = [];
  const send = async body => {
    if (net.fail) throw Object.assign(new Error(), { code: net.fail });
    net.sent.push(copy(body));
    const r = copy(net.db.sync(copy(body)));
    await net.during?.();
    if (net.lose) { net.lose = false; throw Object.assign(new Error(), { code: "offline" }); }
    return r;
  };
  net.db = db;
  const store = await openStore(local, { send, now: () => NOW, onRefused: (error, op) => refused.push([error, op]), onStatus: s => statuses.push(s), ...options });
  const list = name => { let out; store.watch(name, l => (out = l))(); return out; };
  return { store, net, refused, statuses, local, list };
}

test("hors ligne : visible aussitôt, puis envoyé dans l'ordre", async t => {
  const db = server(t), { store, net, list } = await device(db);
  net.fail = "offline";
  const id = await store.create("tasks", { title: "A", done: false });
  await store.patch("tasks/" + id, { done: true });
  assert.deepEqual(list("tasks"), [{ title: "A", done: true, id }]);
  await store.sync();
  assert.deepEqual(store.status(), { state: "offline", pending: 2, lastSync: null });
  net.fail = null;
  await store.sync();
  assert.deepEqual(store.status(), { state: "ok", pending: 0, lastSync: NOW });
  assert.deepEqual(net.sent[0].ops.map(o => o.items[0].type), ["put", "patch"]);
  assert.deepEqual(db.list("tasks"), [{ title: "A", done: true, id }]);
  assert.deepEqual(list("tasks"), db.list("tasks"));
});
test("réponse perdue : renvoi sans doublon", async t => {
  const db = server(t), { store, net } = await device(db);
  await store.create("tasks", { n: 1 });
  net.lose = true;
  assert.equal((await store.sync()).pending, 1);
  assert.equal((await store.sync()).pending, 0);
  assert.equal(db.list("tasks").length, 1);
  assert.equal(net.sent[0].ops[0].id, net.sent[1].ops[0].id);
});
test("modification faite pendant un envoi : gardée puis envoyée", async t => {
  const db = server(t), { store, net, list } = await device(db);
  await store.put("tasks/a", { n: 1 });
  net.during = async () => { net.during = null; await store.patch("tasks/a", { n: 2 }); assert.equal(list("tasks")[0].n, 2); };
  await store.sync();
  assert.deepEqual(db.get("tasks/a"), { n: 2 });
  assert.equal(store.status().pending, 0);
});
test("modification refusée : version du serveur remise, signalée une fois", async t => {
  const db = server(t), { store, refused, list } = await device(db);
  await store.put("tasks/a", { n: 1 }); await store.sync();
  await store.patch("tasks/a", { big: "x".repeat(70 * 1024) });
  await store.put("tasks/b", { n: 1 });
  await store.sync(); await store.sync();
  assert.deepEqual(list("tasks"), [{ n: 1, id: "a" }, { n: 1, id: "b" }]);
  assert.equal(refused.length, 1);
  assert.equal(refused[0][0], "Élément trop volumineux.");
  assert.equal(refused[0][1].items[0].path, "tasks/a");
});
test("deux appareils : champs différents gardés, même champ : dernier reçu", async t => {
  const db = server(t), a = await device(db), b = await device(db);
  await a.store.put("tasks/a", { title: "x", done: false }); await a.store.sync(); await b.store.sync();
  await a.store.patch("tasks/a", { title: "A" }); await b.store.patch("tasks/a", { done: true });
  await a.store.sync(); await b.store.sync(); await a.store.sync();
  for (const d of [a, b]) assert.deepEqual(d.list("tasks"), [{ title: "A", done: true, id: "a" }]);
  await b.store.patch("tasks/a", { title: "B" }); await a.store.patch("tasks/a", { title: "C" });
  await a.store.sync(); await b.store.sync(); await a.store.sync();
  for (const d of [a, b]) assert.equal(d.list("tasks")[0].title, "B");
});
test("supprimé ici, modifié hors ligne là-bas : reste supprimé", async t => {
  const db = server(t), a = await device(db), b = await device(db);
  await a.store.put("tasks/a", { n: 1 }); await a.store.sync(); await b.store.sync();
  await a.store.remove("tasks/a"); await b.store.patch("tasks/a", { n: 2 });
  await a.store.sync(); await b.store.sync(); await a.store.sync();
  for (const d of [a, b]) assert.deepEqual(d.list("tasks"), []);
});
test("base du serveur remplacée : copie remplacée, modifications gardées", async t => {
  const old = server(t), next = server(t), { store, net, list } = await device(old);
  await store.put("tasks/vieux", { n: 1 }); await store.sync();
  next.write([{ type: "put", path: "tasks/neuf", data: { n: 1 } }]);
  await store.put("tasks/attente", { n: 1 });
  net.db = next;
  await store.sync();
  assert.deepEqual(list("tasks").map(x => x.id), ["attente", "neuf"]);
  assert.deepEqual(next.list("tasks").map(x => x.id), ["attente", "neuf"]);
});
test("réponse inattendue : hors ligne, rien de perdu", async t => {
  const db = server(t), good = await device(db);
  await good.store.put("tasks/a", { n: 1 }); await good.store.sync(); await good.store.put("tasks/b", { n: 1 });
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status }), full = { epoch: "e", rev: 1, reset: true, docs: [], results: [] };
  const answers = [() => new Response("<html>", { status: 200 }), () => json({}, 502), () => json({ ...full, epoch: undefined }), () => json(null), () => json(full), () => json({ ...full, docs: [{ path: 3 }] }),
    () => { throw new TypeError("réseau"); }];
  for (const answer of answers) {
    const d = await device(db, { local: good.local, send: httpSend({ fetch: async () => answer() }) });
    assert.deepEqual(await d.store.sync(), { state: "offline", pending: 1, lastSync: NOW });
    assert.deepEqual(d.list("tasks").map(x => x.id), ["a", "b"]);
  }
});
test("adresse refusée par le serveur : dite telle quelle, file gardée puis envoyée", async t => {
  const db = server(t), { store, net, list, local, statuses } = await device(db);
  await store.put("tasks/a", { n: 1 }); await store.sync(); await store.put("tasks/b", { n: 1 });
  const real = await device(db, { local, send: httpSend({ fetch: async () => Response.json({ error: "Demande refusée." }, { status: 403 }) }) });
  assert.deepEqual(await real.store.sync(), { state: "refused", pending: 1, lastSync: NOW });
  net.fail = "refused";
  for (let i = 0; i < 2; i++) assert.deepEqual(await store.sync(), { state: "refused", pending: 1, lastSync: NOW });
  assert.deepEqual([statuses.at(-1).state, list("tasks").map(x => x.id), db.list("tasks").length], ["refused", ["a", "b"], 1]);
  net.fail = null;
  assert.deepEqual(await store.sync(), { state: "ok", pending: 0, lastSync: NOW });
  assert.deepEqual(db.list("tasks").map(x => x.id), ["a", "b"]);
});
test("envoi HTTP : forme de la demande, 401 et attente trop longue", async t => {
  const calls = [], ok = httpSend({ fetch: async (...a) => { calls.push(a); return Response.json({ fait: 1 }); } });
  assert.deepEqual(await ok({ ops: [] }), { fait: 1 });
  assert.equal(calls[0][0], "/api/sync");
  assert.equal(calls[0][1].method, "POST"); assert.equal(calls[0][1].body, '{"ops":[]}');
  await assert.rejects(httpSend({ fetch: async () => new Response("", { status: 401 }) })({}), { code: "login" });
  const never = (url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason)));
  await assert.rejects(httpSend({ fetch: never, timeout: 20 })({}), { code: "offline" });
});
// Une demande dont le test choisit les moments : answer donne les en-têtes, finish le contenu.
function slowSend(t) {
  const net = { state: "attente" }, pause = () => new Promise(setImmediate);
  t.mock.timers.enable({ apis: ["setTimeout", "AbortSignal.timeout"] });
  net.wait = seconds => { t.mock.timers.tick(seconds * 1000); return pause(); };
  const fetch = (url, { signal }) => new Promise((ok, no) => {
    const body = new ReadableStream({ start(c) {
      net.finish = () => { c.enqueue(new TextEncoder().encode('{"fait":1}')); c.close(); return pause(); };
      signal.addEventListener("abort", () => { no(signal.reason); c.error(signal.reason); });
    } });
    net.answer = () => { ok(new Response(body)); return pause(); };
  });
  httpSend({ fetch })({}).then(r => { net.state = r; }, e => { net.state = e.code; });
  return net;
}
test("réponse lente : 20 s pour l'obtenir, puis 2 minutes pour la recevoir", async t => {
  const net = slowSend(t);
  await net.wait(19); await net.answer(); await net.wait(119); assert.equal(net.state, "attente");
  await net.finish(); assert.deepEqual(net.state, { fait: 1 });
});
test("connexion figée avant ou pendant la réponse : abandonnée", async t => {
  const before = slowSend(t); await before.wait(19); assert.equal(before.state, "attente");
  await before.wait(1); assert.equal(before.state, "offline"); t.mock.timers.reset();
  const during = slowSend(t); await during.wait(19); await during.answer(); await during.wait(119); assert.equal(during.state, "attente");
  await during.wait(1); assert.equal(during.state, "offline");
});
test("envoi terminé : aucune minuterie ni connexion laissée derrière", async () => {
  const timers = () => process.getActiveResourcesInfo().filter(r => r === "Timeout").length, before = timers();
  for (const end of [() => Response.json({}), () => new Response("<html>"), () => new Response("", { status: 401 }), () => new Response("", { status: 502 }), () => { throw new TypeError("réseau"); }]) {
    let signal; await httpSend({ fetch: async (url, o) => { ({ signal } = o); return end(); } })({}).catch(() => {});
    assert.deepEqual([timers(), signal.aborted], [before, true], String(end));
  }
});
test("connexion fermée entre-temps : un nouvel essai aussitôt, un seul, et aucun après une réponse ou une attente trop longue", async () => {
  const tries = async (...answers) => {
    const sent = [], fetch = async (url, o) => { sent.push(o.body); return answers.shift()(o.signal); };
    return [await httpSend({ timeout: 20, fetch })({ ops: [] }).catch(e => e.code), sent];
  };
  const cut = () => { throw new TypeError("Load failed"); }, never = signal => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason))), once = '{"ops":[]}';
  assert.deepEqual(await tries(cut, () => Response.json({ fait: 1 })), [{ fait: 1 }, [once, once]]);
  assert.deepEqual(await tries(cut, () => new Response("", { status: 401 })), ["login", [once, once]]);
  assert.deepEqual(await tries(cut, cut), ["offline", [once, once]]);
  assert.deepEqual(await tries(() => new Response("", { status: 502 })), ["offline", [once]]);
  assert.deepEqual(await tries(never), ["offline", [once]]);
});
test("session expirée : file gardée, envoyée après reconnexion même si un envoi était en cours", async t => {
  const db = server(t), { store, net } = await device(db);
  await store.put("tasks/a", { n: 1 });
  net.fail = "login";
  const first = store.sync();
  assert.equal((await first).state, "login");
  assert.equal(store.status().pending, 1);
  const failing = store.sync(); net.fail = null; const after = store.sync();
  await failing; await after;
  assert.deepEqual([store.status().state, store.status().pending], ["ok", 0]);
});
test("450 modifications : paquets de 200, dans l'ordre", async t => {
  const db = server(t), { store, net } = await device(db);
  await Promise.all(Array.from({ length: 450 }, (_, n) => store.merge("tasks/a", { n })));
  await store.sync();
  assert.deepEqual(net.sent.map(s => s.ops.length), [200, 200, 50]);
  assert.deepEqual(net.sent.flatMap(s => s.ops.map(o => o.items[0].data.n)), Array.from({ length: 450 }, (_, n) => n));
  assert.deepEqual(db.get("tasks/a"), { n: 449 });
});
test("envois limités à 900 Ko ; une modification énorme est refusée sur place", async t => {
  const db = server(t), { store, net } = await device(db), text = "é".repeat(25 * 1024);
  for (let i = 0; i < 40; i++) await store.put("tasks/t" + i, { text });
  await store.sync();
  assert.ok(net.sent.length > 1);
  for (const s of net.sent) assert.ok(Buffer.byteLength(JSON.stringify(s)) < 1000 * 1024);
  assert.equal(db.list("tasks").length, 40);
  await assert.rejects(store.put("tasks/x", { text: text.repeat(20) }), /trop volumineuse/);
  assert.equal(store.status().pending, 0);
});
test("watch : filtres, appels utiles seulement, arrêt", async t => {
  const db = server(t), { store } = await device(db), all = [], fav = [], recent = [];
  const stop = store.watch("meals", (l, cached) => all.push([l.length, cached]));
  store.watch("meals", l => fav.push(l.map(x => x.id)), { where: [["favorite", "==", true]] });
  store.watch("meals", l => recent.push(l.map(x => x.id)), { where: [["date", ">=", "2027-01-04"]] });
  assert.deepEqual(all, [[0, true]]);
  await store.sync();
  assert.deepEqual(all, [[0, true], [0, false]]);
  await store.batch([{ type: "put", path: "meals/b", data: { date: "2027-01-05" } }, { type: "put", path: "meals/a", data: { date: "2027-01-01", favorite: true } }]);
  await store.sync(); await store.sync(); await store.put("tasks/x", { n: 1 });
  assert.deepEqual(all.slice(2), [[2, false]]);
  assert.deepEqual(fav.at(-1), ["a"]); assert.deepEqual(recent.at(-1), ["b"]);
  stop();
  await store.remove("meals/a");
  assert.equal(all.length, 3);
  assert.deepEqual(fav.at(-1), []);
});
test("un lot part en un seul envoi", async t => {
  const db = server(t), { store, net } = await device(db);
  await store.batch([{ type: "put", path: "meals/a", data: { n: 1 } }, { type: "put", path: "courses/b", data: { n: 1 } }]);
  await store.sync();
  assert.equal(net.sent[0].ops.length, 1);
  assert.equal(db.get("meals/a"), undefined);
});
test("les objets de l'écran et de l'appelant restent indépendants", async t => {
  const { store, list } = await device(server(t)), data = { tags: ["a"], vide: undefined };
  await store.put("tasks/a", data);
  data.tags.push("b"); list("tasks")[0].tags.push("c");
  assert.deepEqual(list("tasks"), [{ tags: ["a"], id: "a" }]);
});
test("réouverture : copie et file retrouvées sans réseau", async t => {
  const db = server(t), one = await device(db);
  await one.store.put("tasks/a", { n: 1 }); await one.store.sync(); await one.store.put("tasks/b", { n: 1 });
  const two = await device(db, { local: one.local });
  assert.deepEqual(two.list("tasks").map(x => x.id), ["a", "b"]);
  assert.deepEqual([two.store.status().pending, two.store.status().lastSync], [1, NOW]);
});
test("enregistrement local impossible : erreur, et l'affichage revient", async t => {
  const local = memoryLocal(), { store, list } = await device(server(t), { local });
  local.addOp = async () => { throw new Error("plein"); };
  await assert.rejects(store.put("tasks/a", { n: 1 }), /plein/);
  assert.deepEqual(list("tasks"), []);
  assert.equal(store.status().pending, 0);
});
test("copie locale impossible à mettre à jour : rien n'est perdu", async t => {
  const db = server(t), local = memoryLocal(), { store } = await device(db, { local }), commit = local.commit;
  await store.put("tasks/a", { n: 1 });
  local.commit = async () => { throw new Error("plein"); };
  assert.deepEqual([(await store.sync()).state, store.status().pending], ["offline", 1]);
  local.commit = commit;
  assert.deepEqual([(await store.sync()).state, store.status().pending], ["ok", 0]);
  assert.equal(db.list("tasks").length, 1);
});
test("effacer : attend l'envoi en cours, puis tout est vide", async t => {
  const db = server(t), { store, net, list, local } = await device(db);
  await store.put("tasks/a", { n: 1 });
  let cleared;
  net.during = async () => { net.during = null; cleared = store.clear(); };
  await store.sync(); await cleared;
  assert.deepEqual(list("tasks"), []);
  assert.deepEqual(store.status(), { state: "login", pending: 0, lastSync: null });
  const saved = await local.load();
  assert.deepEqual([saved.docs.size, saved.ops.length, saved.meta], [0, 0, {}]);
});
test("état annoncé seulement quand il change", async t => {
  const { store, statuses } = await device(server(t));
  await store.sync(); await store.sync();
  assert.equal(statuses.length, 1);
  await store.put("tasks/a", { n: 1 });
  assert.deepEqual(statuses.map(s => [s.state, s.pending]), [["ok", 0], ["saving", 1], ["ok", 1]]);
});
test("« en attente » annoncé seulement une fois écrit sur l'appareil", async t => {
  const local = memoryLocal(), { store, statuses, list } = await device(server(t), { local }), add = local.addOp;
  let release; local.addOp = async op => { await new Promise(ok => (release = ok)); return add(op); };
  const saved = store.put("tasks/a", { n: 1 });
  while (!release) await null;
  assert.equal(list("tasks").length, 1);
  assert.deepEqual([store.status().state, (await local.load()).ops.length], ["saving", 0]);
  release(); await saved;
  assert.deepEqual([statuses.at(-1).state, store.status().pending, (await local.load()).ops.length], ["offline", 1, 1]);
});
test("une erreur d'affichage n'empêche ni d'enregistrer ni d'envoyer", async t => {
  const errors = t.mock.method(console, "error", () => {}), db = server(t), { store, local } = await device(db, { onRefused: () => { throw new Error("message"); } });
  store.watch("tasks", l => { if (l.length) throw new Error("écran"); });
  let seen; store.watch("tasks", l => (seen = l.length));
  await store.put("tasks/a", { n: 1 }); await store.put("courses/x", { n: 1 });
  assert.equal((await local.load()).ops.length, 2);
  assert.equal(seen, 1);
  assert.deepEqual([(await store.sync()).state, db.list("tasks").length], ["ok", 1]);
  assert.ok(errors.mock.callCount() >= 2);
});
