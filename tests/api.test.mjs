import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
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
  // fetch décompresse de lui-même ; ici les octets restent tels qu'ils arrivent.
  const rawSync = accept => {
    const q = http.request({ port, host: "127.0.0.1", path: "/api/sync", method: "POST", headers: { Origin: SITE, Cookie: cookie, ...(accept && { "Accept-Encoding": accept }) } });
    q.end(JSON.stringify({ epoch: null, since: 0, ops: [] }));
    return Object.assign(once(q, "response").then(async ([r]) => ({ status: r.statusCode, headers: r.headers, body: Buffer.concat(await r.toArray()) })), { leave: () => q.destroy() });
  };
  return { db, app, server, logs, call, post, sync, rawGet, rawSync };
}
const put = (path, data) => ({ type: "put", path, data });
const heavy = Array.from({ length: 200 }, (_, i) => put("tasks/t" + i, { title: "Réviser le partiel n° " + i }));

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
    "GET /api/health public", "GET /api/menus key", "POST /api/courses session", "POST /api/essai key", "POST /api/login page", "POST /api/logout page", "POST /api/logout-all session", "POST /api/menus key", "POST /api/sync session",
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
test("installation hors ligne : version et liste des fichiers", async t => {
  const { call } = await start(t), { files, version } = loadFiles(APP), sw = await (await call("/sw.js")).text();
  assert.ok(sw.includes(version)); assert.doesNotMatch(sw, /__[A-Z]+__/);
  const list = JSON.parse(sw.match(/FILES = (\[.*?\]);/)[1]);
  assert.deepEqual(list.filter(f => !files.has(f)), []);
  for (const f of ["/", "/js/main.js", "/style.css", "/manifest.webmanifest"]) assert.ok(list.includes(f), f);
  for (const f of ["/sw.js", "/index.html"]) assert.ok(!list.includes(f), f);
  assert.equal((await call("/style.css")).headers.get("x-tempo-version"), version);
  assert.equal((await call("/sw.js")).headers.get("cache-control"), "no-cache");
});
test("manifeste, icônes et police", async t => {
  const { call } = await start(t), manifest = await (await call("/manifest.webmanifest")).json(), page = await (await call("/")).text();
  assert.deepEqual([manifest.name, manifest.display, manifest.start_url, manifest.background_color, manifest.theme_color], ["Tempo", "standalone", "/", "#101010", "#101010"]);
  const size = async url => { const b = Buffer.from(await (await call(url)).arrayBuffer()); assert.equal(b.toString("latin1", 1, 4), "PNG", url); return [b.readUInt32BE(16) + "x" + b.readUInt32BE(20), b[25]]; };
  for (const icon of manifest.icons) assert.equal((await size(icon.src))[0], icon.sizes);
  assert.deepEqual(manifest.icons.map(i => [i.sizes, i.purpose ?? "any"]), [["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"]]);
  assert.equal((await size(page.match(/rel="apple-touch-icon" href="([^"]+)"/)[1]))[0], "180x180");
  assert.match(page, /rel="manifest"/);
  assert.match(await (await call("/fonts/OFL.txt")).text(), /SIL OPEN FONT LICENSE/);
  assert.doesNotMatch(page + await (await call("/style.css")).text(), /https?:\/\//);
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
test("autre adresse que la nôtre : dite une fois dans le journal, cinq au plus", async t => {
  const { call, sync, logs } = await start(t), from = async Origin => assert.equal((await sync({}, { Origin })).status, 403);
  await from("https://autre.exemple"); await from("https://autre.exemple");
  assert.equal((await call("/api/sync", { method: "POST" })).status, 403); // sans Origin
  assert.deepEqual(logs, ['Adresse refusée : "https://autre.exemple" au lieu de "https://tempo.exemple" (PUBLIC_URL).']);
  for (let i = 0; i < 9; i++) await from(`https://robot${i}.exemple`);
  assert.equal(logs.length, 5);
});
test("adresse reçue d'un inconnu : coupée et sans danger pour le journal", async t => {
  const { sync, logs } = await start(t), long = 'x"' + "y".repeat(200);
  for (const Origin of [long, long + "z", "\x9b2J"]) await sync({}, { Origin });
  assert.deepEqual(logs.map(l => l.match(/^Adresse refusée : (".*") au lieu de "https:\/\/tempo\.exemple" \(PUBLIC_URL\)\.$/)[1]), [JSON.stringify(long.slice(0, 100)), '"?2J"']);
});
// Le vrai programme, avec ses propres données.
function launch(t, env) {
  const dir = mkdtempSync(join(tmpdir(), "tempo-")), p = spawn(process.execPath, [fileURLToPath(new URL("../server/main.js", import.meta.url))], { env: { ...process.env, DATA_DIR: dir, PORT: "0", ...env } });
  const closed = once(p, "close"); let text = "";
  for (const s of [p.stdout, p.stderr]) s.setEncoding("utf8").on("data", d => (text += d));
  t.after(async () => { p.kill(); await closed; rmSync(dir, { recursive: true }); });
  return { dir, p, closed, text: () => text };
}
test("adresse publique incomplète : une ligne claire et l'arrêt, sans toucher aux données", async t => {
  for (const PUBLIC_URL of ["tempo.exemple", "tempo.exemple:443", "", "ftp://tempo.exemple"]) {
    const { dir, closed, text } = launch(t, { PUBLIC_URL });
    assert.deepEqual([(await closed)[0], text()], [1, `PUBLIC_URL n'est pas une adresse complète : ${JSON.stringify(PUBLIC_URL)}. Écris-la en entier, comme https://tempo.exemple.\n`]);
    assert.deepEqual(readdirSync(dir), []);
  }
});
test("adresse publique jamais remplie : dite au démarrage", async t => {
  const { p, text } = launch(t, { PUBLIC_URL: "https://ADRESSE_DE_TEMPO" });
  while (!text().includes("Tempo écoute")) await once(p.stdout, "data");
  assert.ok(text().split("\n").includes("PUBLIC_URL n'est pas remplie : remplace ADRESSE_DE_TEMPO par l'adresse de l'app."), text());
});
test("grande réponse compressée pour qui l'accepte, inchangée pour les autres", async t => {
  const { db, rawSync, sync } = await start(t); db.write(heavy);
  const plain = await rawSync();
  assert.equal(JSON.parse(plain.body).docs.length, 200);
  for (const accept of ["gzip, deflate, br, zstd", "br;q=1.0, GZIP ; q=0.5", "gzip;q=1.000"]) {
    const { status, headers, body } = await rawSync(accept);
    assert.deepEqual([status, headers["content-encoding"], headers.vary, headers["content-type"], headers["cache-control"]], [200, "gzip", "Accept-Encoding", "application/json; charset=utf-8", "no-store"], accept);
    assert.equal(Number(headers["content-length"]), body.length);
    assert.ok(body.length * 3 < plain.body.length, `${plain.body.length} puis ${body.length} octets`);
    assert.deepEqual(zlib.gunzipSync(body), plain.body);
  }
  for (const accept of ["identity", "br, deflate", "gzip;q=0", "gzip ; q=0.000, br", "x-gzip"]) {
    const { status, headers, body } = await rawSync(accept);
    assert.deepEqual([status, headers["content-encoding"], headers.vary], [200, undefined, "Accept-Encoding"], accept);
    assert.deepEqual(body, plain.body);
  }
  assert.equal((await (await sync({ epoch: null, since: 0, ops: [] })).json()).docs.length, 200);
});
test("petite réponse : la même avec ou sans gzip", async t => {
  const { db, rawSync } = await start(t); db.write(heavy.slice(0, 5));
  const strip = ({ headers: { date, ...headers }, ...r }) => ({ ...r, headers }), [plain, asked] = [strip(await rawSync()), strip(await rawSync("gzip"))];
  assert.deepEqual(asked, plain);
  assert.deepEqual([plain.headers.vary, plain.headers["content-encoding"], JSON.parse(plain.body).docs.length], [undefined, undefined, 5]);
});
test("compression impossible : la réponse part telle quelle", async t => {
  const { db, rawSync, logs } = await start(t), fail = new Error("mémoire"); db.write(heavy);
  for (const broken of [(text, done) => done(fail), () => { throw fail; }]) {
    const { mock } = t.mock.method(zlib, "gzip", broken), { status, headers, body } = await rawSync("gzip");
    assert.equal(mock.callCount(), 1); mock.restore();
    assert.deepEqual([status, headers["content-encoding"], JSON.parse(body).docs.length, logs], [200, undefined, 200, []]);
  }
});
test("client parti pendant la compression : ni erreur ni journal", async t => {
  const { db, app, server, rawSync, logs, call } = await start(t), real = zlib.gzip; db.write(heavy);
  let served, gone, resume;
  server.removeAllListeners("request").on("request", (q, r) => { served = app(q, r); gone = once(r, "close"); });
  const compressing = new Promise(ok => t.mock.method(zlib, "gzip", (text, done) => { resume = () => real(text, done); ok(); }));
  const asked = rawSync("gzip"); await Promise.race([compressing, asked]);
  asked.leave(); await assert.rejects(asked); await gone; resume(); await served;
  assert.deepEqual(logs, []);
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
