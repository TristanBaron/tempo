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

const PASSWORD = "un mot de passe d'essai", site = loadFiles(fileURLToPath(new URL("../app", import.meta.url)));

async function run(kind) {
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
    const a = await open(), b = await open();
    assert.deepEqual(await sync(a), ["login", 0]);
    assert.equal(await a.evaluate(p => fetch("/api/login", { method: "POST", body: JSON.stringify({ password: p }) }).then(r => r.status), PASSWORD), 204);
    assert.deepEqual(await sync(a), ["ok", 0]);

    await context.setOffline(true);
    await a.evaluate(() => store.create("tasks", { title: "A" })); await b.evaluate(() => store.create("tasks", { title: "B" }));
    for (const p of [a, b]) await soon(p, ["A", "B"]);
    assert.deepEqual(await sync(a), ["offline", 2]);
    await context.setOffline(false);
    await Promise.all([sync(a), sync(b)]);
    for (const p of [a, b]) { await soon(p, ["A", "B"]); assert.deepEqual(await sync(p), ["ok", 0]); }
    assert.deepEqual(db.list("tasks").map(t => t.title).sort(), ["A", "B"]);

    // Page fermée juste après une modification : elle est retrouvée à la réouverture.
    await context.setOffline(true);
    await a.evaluate(() => store.create("tasks", { title: "C" })); await a.close();
    await context.setOffline(false);
    const c = await open();
    assert.deepEqual(await titles(c), ["A", "B", "C"]);
    assert.deepEqual(await sync(c), ["ok", 0]);
    assert.equal(db.list("tasks").length, 3);

    // Connexion à IndexedDB coupée par le navigateur : rouverte sans perte.
    await c.evaluate(async () => {
      const real = IDBDatabase.prototype.transaction; let broken = true;
      IDBDatabase.prototype.transaction = function (...args) { if (broken) { broken = false; this.close(); } return real.apply(this, args); };
      await store.create("tasks", { title: "D" });
    });
    assert.deepEqual(await sync(c), ["ok", 0]);
    assert.equal(db.list("tasks").length, 4);

    // Tout effacer vide aussi l'autre onglet.
    await c.evaluate(() => store.clear());
    for (const p of [b, c]) await soon(p, []);
    assert.equal(await b.evaluate(() => store.status().state), "login");
    assert.deepEqual(await titles(await open()), []);
    console.log(`Hors ligne (${kind}) : tout passe`);
  } finally { await browser.close(); server.closeAllConnections(); server.close(); db.close(); }
}
await Promise.all((process.env.BROWSERS ?? "chromium").split(",").map(run));
