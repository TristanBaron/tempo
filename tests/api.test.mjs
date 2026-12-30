import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server/app.js";
import { setPassword } from "../server/auth.js";
import { openDb } from "../server/db.js";
import { loadFiles } from "../server/static.js";

const PASSWORD = "un mot de passe d'essai", SITE = "https://tempo.exemple", KEY = "k".repeat(40);
const APP = fileURLToPath(new URL("../app", import.meta.url));

async function start(t, options = {}) {
  const db = openDb(":memory:"), logs = [];
  await setPassword(db, PASSWORD);
  const app = createApp({ db, publicUrl: SITE, menusKey: KEY, site: loadFiles(APP), log: l => logs.push(l), ...options });
  const server = http.createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const { port } = server.address();
  const call = (path, init = {}) => fetch(`http://127.0.0.1:${port}${path}`, init);
  const post = (path, body, headers = {}) => call(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { Origin: SITE, ...headers } });
  const cookie = (await post("/api/login", { password: PASSWORD })).headers.get("set-cookie").split(";")[0];
  const sync = (body, headers) => post("/api/sync", body, { Cookie: cookie, ...headers });
  // fetch corrige les chemins ; ici la demande part telle quelle.
  const rawGet = path => new Promise((ok, ko) => http.get({ port, host: "127.0.0.1", path }, r => { r.resume(); ok(r.statusCode); }).on("error", ko));
  return { db, app, logs, call, post, sync, rawGet };
}
const put = (path, data) => ({ type: "put", path, data });

test("synchronisation : envoi, réception et suppression", async t => {
  const { sync, db } = await start(t);
  const r = await sync({ epoch: null, since: 0, ops: [{ id: "1", items: [put("tasks/a", { title: "été" })] }] });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const first = await r.json();
  assert.deepEqual(first, { epoch: db.epoch, rev: 1, reset: true, docs: [{ path: "tasks/a", data: { title: "été" }, rev: 1 }], results: [{ id: "1", ok: true }] });
  const next = await (await sync({ epoch: first.epoch, since: first.rev, ops: [{ id: "2", items: [{ type: "remove", path: "tasks/a" }] }] })).json();
  assert.deepEqual(next, { epoch: db.epoch, rev: 2, reset: false, docs: [{ path: "tasks/a", data: null, rev: 2 }], results: [{ id: "2", ok: true }] });
});
test("synchronisation : contenu invalide", async t => {
  const { sync } = await start(t), ops = n => Array.from({ length: n }, (_, i) => ({ id: "o" + i, items: [put("tasks/a", { i })] }));
  for (const bad of ["", "{", "null", "[]", {}, { epoch: null, since: 0 }, { epoch: null, since: 0, ops: {} }, { epoch: null, since: 0, ops: ops(201) }]) assert.equal((await sync(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await sync({ epoch: null, since: 0, ops: ops(200) })).status, 200);
  assert.equal((await sync("x".repeat(1024 * 1024 + 1))).status, 413);
});
test("liste complète des routes et de leur accès", async t => {
  const { app } = await start(t);
  assert.deepEqual(app.access.toSorted(), [
    "GET /api/health public", "POST /api/essai key", "POST /api/login page", "POST /api/logout page", "POST /api/logout-all session", "POST /api/sync session",
  ]);
});
test("sans session, rien n'est lisible ni modifiable", async t => {
  const { app, post, db } = await start(t), body = { epoch: null, since: 0, ops: [{ id: "1", items: [put("tasks/a", {})] }] };
  for (const route of app.access.filter(a => a.endsWith(" session"))) for (const headers of [{}, { "X-Tempo-Key": KEY }, { Cookie: "__Host-tempo=invente" }]) {
    const r = await post(route.split(" ")[1], body, headers);
    assert.equal(r.status, 401, route);
    assert.deepEqual(await r.json(), { error: "Connexion nécessaire." });
  }
  assert.equal(db.list("tasks").length, 0);
});
test("fichiers de l'app et leurs types", async t => {
  const { call } = await start(t), page = await call("/");
  assert.equal(await page.text(), readFileSync(join(APP, "index.html"), "utf8"));
  assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal((await call("/js/main.js?v=1")).headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal((await call("/style.css")).headers.get("content-type"), "text/css; charset=utf-8");
  const head = await call("/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await call("/", { method: "POST" })).status, 405);
});
test("types des futurs fichiers, version liée au contenu, fichiers cachés ignorés", t => {
  const dir = mkdtempSync(join(tmpdir(), "tempo-"));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, "icons")); mkdirSync(join(dir, ".git"));
  const types = { "index.html": "text/html; charset=utf-8", "a.svg": "image/svg+xml", "icons/b.png": "image/png", "c.woff2": "font/woff2", "d.webmanifest": "application/manifest+json" };
  for (const f of Object.keys(types)) writeFileSync(join(dir, f), f);
  writeFileSync(join(dir, ".git", "config"), "x"); writeFileSync(join(dir, ".DS_Store"), "x");
  const one = loadFiles(dir);
  assert.deepEqual([...one.files.keys()].toSorted(), ["/", "/a.svg", "/c.woff2", "/d.webmanifest", "/icons/b.png", "/index.html"]);
  for (const [f, type] of Object.entries(types)) assert.equal(one.files.get("/" + f).type, type);
  assert.equal(loadFiles(dir).version, one.version);
  writeFileSync(join(dir, "a.svg"), "autre");
  assert.notEqual(loadFiles(dir).version, one.version);
  writeFileSync(join(dir, "inconnu.xyz"), "x");
  assert.throws(() => loadFiles(dir), /inconnu\.xyz/);
});
test("aucun fichier hors de l'app", async t => {
  const { rawGet } = await start(t);
  for (const path of ["/../server/main.js", "/..%2fpackage.json", "/%2e%2e/package.json", "/js/../../package.json", "/..\\package.json", "/.git/config", "/server/main.js", "/js", "/js/", "//", "/index.html/", "/%00", "/constructor", "/api/constructor"])
    assert.equal(await rawGet(path), 404, path);
});
test("en-têtes de protection partout", async t => {
  const { call } = await start(t);
  for (const path of ["/", "/api/health", "/absent"]) {
    const h = (await call(path)).headers;
    for (const rule of ["default-src 'self'", "script-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'"]) assert.ok(h.get("content-security-policy").split("; ").includes(rule), rule);
    assert.equal(h.get("x-content-type-options"), "nosniff");
    assert.equal(h.get("referrer-policy"), "no-referrer");
  }
});
test("fichier inchangé : pas renvoyé", async t => {
  const { call } = await start(t), r = await call("/style.css"), etag = r.headers.get("etag");
  assert.equal(r.headers.get("cache-control"), "no-cache");
  const again = await call("/style.css", { headers: { "If-None-Match": etag } });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get("etag"), etag);
  assert.equal((await call("/style.css", { headers: { "If-None-Match": '"autre"' } })).status, 200);
});
test("panne interne : 500 sans détail, journal sans contenu, serveur toujours là", async t => {
  const { sync, db, logs, call } = await start(t);
  db.raw.exec("CREATE TRIGGER panne BEFORE INSERT ON docs BEGIN SELECT RAISE(ABORT, 'disque privé'); END");
  const r = await sync({ epoch: null, since: 0, ops: [{ id: "1", items: [put("tasks/a", { title: "privé" })] }] });
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "Erreur interne." });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^POST \/api\/sync : /);
  assert.doesNotMatch(logs[0], /privé/);
  assert.equal((await call("/api/health")).status, 200);
});
test("arrêt demandé par le conteneur : propre et rapide", { skip: process.platform === "win32" && "signal propre à Linux" }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "tempo-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const p = spawn(process.execPath, [fileURLToPath(new URL("../server/main.js", import.meta.url))], { env: { ...process.env, DATA_DIR: dir, PORT: "0" } });
  await once(p.stdout, "data");
  p.kill("SIGTERM");
  assert.deepEqual(await once(p, "exit"), [0, null]);
});
