import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server/app.js";
import { createAuth, setPassword } from "../server/auth.js";
import { openDb } from "../server/db.js";

const PASSWORD = "un mot de passe d'essai", SITE = "https://tempo.exemple", MINUTE = 6e4, DAY = 864e5;
const TOO_MANY = "Trop d'essais. Réessaie dans 15 minutes.";

async function start(t, { password = PASSWORD, ...options } = {}) {
  const db = openDb(":memory:"), clock = { at: Date.parse("2027-01-04T10:00:00Z") };
  if (password) await setPassword(db, password);
  const server = http.createServer(createApp({ db, publicUrl: SITE + "/", now: () => new Date(clock.at), ...options })).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, { body, ip, cookie, origin = SITE } = {}) => fetch(base + path, { method: "POST", body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: { ...(origin && { Origin: origin }), ...(ip && { "X-Forwarded-For": ip }), ...(cookie && { Cookie: cookie }) } });
  const login = (value = PASSWORD, ip = "1.1.1.1") => post("/api/login", { body: { password: value }, ip });
  const enter = async ip => (await login(PASSWORD, ip)).headers.get("set-cookie").split(";")[0];
  return { db, clock, post, login, enter };
}
const error = async r => (await r.json()).error;

test("connexion : cookie protégé, et seule son empreinte est gardée", async t => {
  const { db, login } = await start(t), r = await login();
  assert.equal(r.status, 204);
  const [pair, ...flags] = r.headers.get("set-cookie").split("; "), token = pair.split("=")[1];
  assert.equal(pair.split("=")[0], "__Host-tempo");
  assert.deepEqual(flags.sort(), ["HttpOnly", "Max-Age=34560000", "Path=/", "SameSite=Strict", "Secure"]);
  assert.equal(Buffer.from(token, "base64url").length, 32);
  const dump = JSON.stringify([db.raw.prepare("SELECT * FROM sessions").all(), db.raw.prepare("SELECT * FROM meta").all()]);
  assert.ok(dump.includes(createHash("sha256").update(token).digest("hex")));
  assert.ok(!dump.includes(token) && !dump.includes(PASSWORD));
});
test("mauvais mot de passe, contenu invalide", async t => {
  const { login, post } = await start(t), r = await login("autre chose du tout");
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("set-cookie"), null);
  assert.equal(await error(r), "Mot de passe incorrect.");
  for (const body of ["", "pas du json", "null", {}, { password: 3 }, { password: "x".repeat(1025) }]) assert.equal((await post("/api/login", { body, ip: "2.2.2.2" })).status, 400, JSON.stringify(body));
  assert.equal((await post("/api/login", { body: "x".repeat(11 * 1024) })).status, 413);
});
test("aucun mot de passe défini", async t => {
  const { login } = await start(t, { password: null });
  for (let i = 0; i < 7; i++) assert.equal((await login()).status, 503);
  assert.equal(await error(await login()), "Aucun mot de passe n'est défini.");
});
test("5 échecs bloquent l'adresse 15 minutes, pas les autres", async t => {
  const { login, clock } = await start(t);
  for (let i = 0; i < 5; i++) assert.equal((await login("faux faux faux")).status, 401);
  const r = await login();
  assert.equal(r.status, 429);
  assert.equal(await error(r), TOO_MANY);
  assert.equal((await login(PASSWORD, "2.2.2.2")).status, 204);
  clock.at += 15 * MINUTE + 1;
  assert.equal((await login()).status, 204);
});
test("des essais simultanés ne contournent pas la limite", async t => {
  const { login } = await start(t);
  const codes = (await Promise.all(Array.from({ length: 12 }, () => login("faux faux faux")))).map(r => r.status);
  assert.deepEqual([codes.filter(c => c === 401).length, codes.filter(c => c === 429).length], [5, 7]);
});
test("une réussite efface les échecs de l'adresse", async t => {
  const { login } = await start(t);
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) assert.equal((await login("faux faux faux")).status, 401);
    assert.equal((await login()).status, 204);
  }
});
test("l'adresse retenue est celle ajoutée par le proxy", async t => {
  const { login } = await start(t);
  for (let i = 0; i < 5; i++) await login("faux faux faux", `9.9.9.${i}, 1.1.1.1`);
  assert.equal((await login(PASSWORD, "8.8.8.8, 1.1.1.1")).status, 429);
});
test("30 échecs en une heure bloquent toute connexion, pas les sessions ouvertes", async t => {
  const { login, enter, post, clock } = await start(t), cookie = await enter("5.5.5.5");
  for (let i = 0; i < 30; i++) assert.equal((await login("faux faux faux", `1.1.1.${i}`)).status, 401);
  const blocked = await login(PASSWORD, "5.5.5.5");
  assert.equal(blocked.status, 429);
  assert.equal(await error(blocked), "Trop d'essais. Réessaie dans une heure.");
  assert.equal((await post("/api/logout-all", { cookie })).status, 204);
  clock.at += 60 * MINUTE + 1;
  assert.equal((await login()).status, 204);
});
test("session : prolongée si elle sert, refusée après 400 jours", async t => {
  const { enter, post, clock, db } = await start(t), used = () => db.raw.prepare("SELECT last_used FROM sessions").get()?.last_used;
  const cookie = await enter(), first = used();
  const auth = createAuth({ db, now: () => new Date(clock.at) }), check = () => auth.check({ headers: { cookie: "autre=1; " + cookie } });
  clock.at += DAY / 2;
  assert.deepEqual(check(), { cookie: null });
  assert.equal(used(), first);
  clock.at += DAY;
  assert.match(check().cookie, new RegExp("^" + cookie + "; .*Max-Age=34560000"));
  assert.equal(used(), clock.at);
  clock.at += 399 * DAY;
  assert.ok(check());
  clock.at += 400 * DAY + 1;
  assert.equal(check(), null);
  assert.equal((await post("/api/logout-all", { cookie })).status, 401);
});
test("déconnexion d'un appareil, puis de tous", async t => {
  const { enter, post } = await start(t), [a, b, c] = [await enter(), await enter(), await enter()];
  const out = await post("/api/logout", { cookie: a });
  assert.equal(out.status, 204);
  assert.match(out.headers.get("set-cookie"), /^__Host-tempo=; .*Max-Age=0/);
  assert.equal((await post("/api/logout-all", { cookie: a })).status, 401);
  assert.equal((await post("/api/logout-all", { cookie: b })).status, 204);
  assert.equal((await post("/api/logout-all", { cookie: c })).status, 401);
  assert.equal((await post("/api/logout", { cookie: c })).status, 204);
});
test("cookie absent, vide ou inventé", async t => {
  const { post } = await start(t);
  for (const cookie of [undefined, "__Host-tempo=", "__Host-tempo=abc", "tempo=abc", "=;;"]) assert.equal((await post("/api/logout-all", { cookie })).status, 401);
});
test("demande venant d'un autre site refusée", async t => {
  const { post, enter } = await start(t), cookie = await enter();
  for (const origin of [null, "null", "https://autre.exemple", "http://tempo.exemple", SITE + ".fr"])
    for (const path of ["/api/login", "/api/logout", "/api/logout-all"]) assert.equal((await post(path, { origin, cookie, body: { password: PASSWORD } })).status, 403, path + origin);
  assert.equal((await post("/api/logout-all", { cookie })).status, 204);
});
test("la clé des menus n'ouvre pas de session, et reste acceptée pendant un blocage", async t => {
  const key = "k".repeat(40), { login, db } = await start(t, { menusKey: key });
  for (let i = 0; i < 30; i++) await login("faux faux faux", `1.1.1.${i}`);
  const app = http.createServer(createApp({ db, publicUrl: SITE, menusKey: key })).listen(0, "127.0.0.1");
  await once(app, "listening"); t.after(() => { app.closeAllConnections(); app.close(); });
  const call = path => fetch(`http://127.0.0.1:${app.address().port}${path}`, { method: "POST", body: "x", headers: { "X-Tempo-Key": key, Origin: SITE } });
  assert.equal((await call("/api/menus")).status, 400); // la clé passe, le contenu « x » non
  assert.equal((await call("/api/logout-all")).status, 401);
});
test("mot de passe : 12 caractères au moins, le changer ferme les sessions", async t => {
  const { db, enter, post, login } = await start(t), cookie = await enter();
  await assert.rejects(setPassword(db, "onze caract"), /12 caractères/);
  await setPassword(db, "un autre mot de passe");
  assert.equal((await post("/api/logout-all", { cookie })).status, 401);
  assert.equal((await login()).status, 401);
  assert.equal((await login("un autre mot de passe")).status, 204);
});
test("commande mot-de-passe", async t => {
  const dir = mkdtempSync(join(tmpdir(), "tempo-")), cli = fileURLToPath(new URL("../server/cli.js", import.meta.url));
  t.after(() => rmSync(dir, { recursive: true }));
  const run = async (input, ...args) => {
    const p = spawn(process.execPath, [cli, ...args], { env: { ...process.env, DATA_DIR: dir } });
    let out = ""; for (const s of [p.stdout, p.stderr]) s.on("data", d => (out += d));
    p.stdin.end(input);
    return [(await once(p, "close"))[0], out];
  };
  const [code, out] = await run(`${PASSWORD}\n${PASSWORD}\n`, "mot-de-passe");
  assert.equal(code, 0, out);
  assert.ok(!out.includes(PASSWORD));
  for (const [input, message] of [["a a a a a a a\nb b b b b b b\n", /différents/], ["court\ncourt\n", /12 caractères/], [PASSWORD + "\n", /annulé/i]]) {
    const [bad, text] = await run(input, "mot-de-passe");
    assert.equal(bad, 1); assert.match(text, message);
  }
  assert.match((await run("", "inconnue"))[1], /mot-de-passe/);
  const db = openDb(join(dir, "tempo.db"));
  try { assert.match(await createAuth({ db }).login(PASSWORD, "x"), /^__Host-tempo=/); } finally { db.close(); }
});
