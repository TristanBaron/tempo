// Copie locale dans un vrai navigateur. BROWSERS=chromium,webkit pour choisir.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import * as playwright from "playwright";
import { createApp } from "../server/app.js";
import { setPassword } from "../server/auth.js";
import { openDb } from "../server/db.js";
import { loadFiles } from "../server/static.js";
import { limited } from "./harness.mjs";

const PASSWORD = "un mot de passe d'essai", site = loadFiles(fileURLToPath(new URL("../app", import.meta.url)));

async function run(kind, at) {
  const db = openDb(":memory:"); await setPassword(db, PASSWORD);
  let app; const server = http.createServer((q, r) => app(q, r)).listen(0); await once(server, "listening");
  const url = `http://localhost:${server.address().port}`;
  app = createApp({ db, site, publicUrl: url, secureCookie: false });
  const browser = await playwright[kind].launch();
  try {
    const context = await browser.newContext();
    // Une page vide de l'app : seul le stockage est essayé ici.
    await context.route(url + "/vide", r => r.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    const open = async () => {
      const page = await context.newPage(); await page.goto(url + "/vide");
      await page.evaluate(async () => {
        const [{ openLocal }, { httpSend, openStore }] = await Promise.all([import("/js/local.js"), import("/js/store.js")]);
        window.store = await openStore(await openLocal(), { send: httpSend() });
        window.titles = () => { let out; store.watch("tasks", l => (out = l.map(t => t.title).sort()))(); return out; };
      });
      return page;
    };
    const titles = p => p.evaluate(() => window.titles()), sync = p => p.evaluate(() => store.sync().then(s => [s.state, s.pending]));
    const soon = async (p, wanted) => { for (let i = 0; ; i++) { try { return assert.deepEqual(await titles(p), wanted); } catch (e) { if (i > 40) throw e; await p.waitForTimeout(50); } } };
    at("deux onglets et connexion");
    const a = await open(), b = await open();
    assert.deepEqual(await sync(a), ["login", 0]);
    assert.equal(await a.evaluate(p => fetch("/api/login", { method: "POST", body: JSON.stringify({ password: p }) }).then(r => r.status), PASSWORD), 204);
    assert.deepEqual(await sync(a), ["ok", 0]);

    at("deux onglets hors ligne");
    await context.setOffline(true);
    await a.evaluate(() => store.create("tasks", { title: "A" })); await b.evaluate(() => store.create("tasks", { title: "B" }));
    for (const p of [a, b]) await soon(p, ["A", "B"]);
    assert.deepEqual(await sync(a), ["offline", 2]);
    await context.setOffline(false);
    at("deux onglets synchronisés ensemble");
    await Promise.all([sync(a), sync(b)]);
    for (const p of [a, b]) { await soon(p, ["A", "B"]); assert.deepEqual(await sync(p), ["ok", 0]); }
    assert.deepEqual(db.list("tasks").map(t => t.title).sort(), ["A", "B"]);

    // Page fermée juste après une modification : elle est retrouvée à la réouverture.
    at("Page fermée juste après une modification");
    await context.setOffline(true);
    await a.evaluate(() => store.create("tasks", { title: "C" })); await a.close();
    await context.setOffline(false);
    const c = await open();
    assert.deepEqual(await titles(c), ["A", "B", "C"]);
    assert.deepEqual(await sync(c), ["ok", 0]);
    assert.equal(db.list("tasks").length, 3);

    // Connexion à IndexedDB coupée par le navigateur : rouverte sans perte.
    at("Connexion à IndexedDB coupée par le navigateur");
    await c.evaluate(async () => {
      const real = IDBDatabase.prototype.transaction; let broken = true;
      IDBDatabase.prototype.transaction = function (...args) { if (broken) { broken = false; this.close(); } return real.apply(this, args); };
      await store.create("tasks", { title: "D" });
    });
    assert.deepEqual(await sync(c), ["ok", 0]);
    assert.equal(db.list("tasks").length, 4);

    // Tout effacer vide aussi l'autre onglet.
    at("Tout effacer vide aussi l'autre onglet");
    await c.evaluate(() => store.clear());
    for (const p of [b, c]) await soon(p, []);
    assert.equal(await b.evaluate(() => store.status().state), "login");
    assert.deepEqual(await titles(await open()), []);

    // Le stockage seul, connexion coupée à différents moments. live : connexions restées ouvertes.
    at("Le stockage seul, connexion coupée à différents moments");
    const d = await open();
    await d.evaluate(async () => {
      const { open } = IDBFactory.prototype, { close } = IDBDatabase.prototype; window.live = new Set();
      IDBFactory.prototype.open = function (...args) { const r = open.apply(this, args); r.addEventListener("success", () => live.add(r.result)); return r; };
      IDBDatabase.prototype.close = function () { live.delete(this); close.call(this); };
      window.local = await (await import("/js/local.js")).openLocal();
      window.saved = async () => { const { docs, ops, meta } = await local.load(); return [[...docs.keys()].join(), ops.map(o => o.id).join(), meta.since]; };
    });
    // Deux opérations proches, coupées avant de commencer, ensemble, puis l'une après l'autre : une seule connexion reste ouverte, rien n'est perdu.
    at("Deux opérations proches, coupées avant de commencer, ensemble, puis l'une après l'autre");
    assert.deepEqual(await d.evaluate(async () => {
      const { transaction } = IDBDatabase.prototype, add = id => local.addOp({ id }), left = []; let fail = [], late;
      IDBDatabase.prototype.transaction = function (...args) { const tx = transaction.apply(this, args); fail.shift()?.(tx); return tx; };
      for (const db of live) db.close();
      await Promise.all([add("a"), add("b")]); left.push(live.size);
      const now = tx => queueMicrotask(() => tx.abort()); fail = [now, now];
      await Promise.all([add("c"), add("d")]); left.push(live.size);
      const written = new Promise(ok => { late = tx => tx.addEventListener("complete", e => { e.stopImmediatePropagation(); ok(tx); }); }); fail = [late, now];
      const first = add("e"); await add("f"); (await written).dispatchEvent(new Event("abort")); await first; left.push(live.size);
      // Fin de la seconde jamais annoncée par le navigateur, comme WebKit sous Linux.
      const lost = tx => { tx.addEventListener("abort", e => e.stopImmediatePropagation()); now(tx); }; fail = [now, lost];
      await Promise.all([add("i"), add("j")]); left.push(live.size);
      return [left, await saved()];
    }), [[1, 1, 1, 1], ["", "a,b,c,d,e,f,i,j", undefined]]);
    // Copie remplacée, mais interrompue au milieu aux deux essais : l'ancienne reste entière, la file aussi.
    at("Copie remplacée, mais interrompue au milieu aux deux essais");
    assert.deepEqual(await d.evaluate(async () => {
      const { put } = IDBObjectStore.prototype, docs = (...paths) => paths.map(path => ({ path, data: {} })); let n = 0;
      await local.commit({ docs: docs("tasks/1", "tasks/2"), doneIds: ["a"], meta: { since: 1 } });
      IDBObjectStore.prototype.put = function (...args) { if (n++ % 2) throw new DOMException("coupé", "InvalidStateError"); return put.apply(this, args); };
      const error = await local.commit({ docs: docs("tasks/3", "tasks/4"), doneIds: ["b"], meta: { since: 2 }, reset: true }).catch(e => e.name);
      IDBObjectStore.prototype.put = put; return [error, n, await saved()];
    }), ["InvalidStateError", 4, ["tasks/1,tasks/2", "b,c,d,e,f,i,j", 1]]);
    // Réouverture qui répond après le délai : signalée, refermée au lieu de rester ouverte, et l'enregistrement suivant passe.
    at("Réouverture qui répond après le délai");
    assert.deepEqual(await d.evaluate(async () => {
      const { open } = IDBFactory.prototype, { setTimeout } = window; let answer; const opened = new Promise(ok => { answer = ok; });
      window.setTimeout = (f, ms) => setTimeout(f, ms / 50);
      IDBFactory.prototype.open = function (...args) { const r = open.apply(this, args); r.addEventListener("success", e => { e.stopImmediatePropagation(); answer(r); }, { once: true }); return r; };
      for (const db of live) db.close();
      const error = await local.addOp({ id: "g" }).catch(e => e.message); (await opened).dispatchEvent(new Event("success")); const late = live.size;
      IDBFactory.prototype.open = open; window.setTimeout = setTimeout; await local.addOp({ id: "h" }); return [error, late, live.size, (await saved())[1]];
    }), ["Stockage local sans réponse.", 0, 1, "b,c,d,e,f,i,j,h"]);
    console.log(`Hors ligne (${kind}) : tout passe`);
  } finally { await browser.close(); server.closeAllConnections(); server.close(); db.close(); }
}
await Promise.all((process.env.BROWSERS ?? "chromium").split(",").map(kind => limited(kind, at => run(kind, at))));
