import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server/app.js";

const KEY = "k".repeat(40);
async function start(t, options) {
  const server = http.createServer(createApp(options)).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init) => fetch(base + path, init);
}
const send = (body, key) => ({ method: "POST", body, headers: key ? { "X-Tempo-Key": key } : {} });

test("état du serveur", async t => {
  const call = await start(t, {});
  const r = await call("/api/health");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(r.headers.get("cache-control"), "no-store");
});
test("essai : clé exigée", async t => {
  const call = await start(t, { menusKey: KEY });
  assert.equal((await call("/api/essai", send("abc"))).status, 401);
  assert.equal((await call("/api/essai", send("abc", KEY + "x"))).status, 401);
  const r = await call("/api/essai", send("été", KEY));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { recu: 5 });
});
test("essai : clé absente ou trop courte sur le serveur", async t => {
  for (const menusKey of [undefined, "", "k".repeat(31)]) {
    const call = await start(t, { menusKey });
    assert.equal((await call("/api/essai", send("abc", menusKey || "x"))).status, 503);
  }
});
test("corps limité à 1 Mo, avec ou sans taille annoncée", async t => {
  const call = await start(t, { menusKey: KEY });
  const big = new Uint8Array(1024 * 1024 + 1);
  assert.equal((await call("/api/essai", send(big.subarray(1), KEY))).status, 200);
  assert.equal((await call("/api/essai", send(big, KEY))).status, 413);
  const stream = new ReadableStream({ start(c) { c.enqueue(big); c.close(); } });
  assert.equal((await call("/api/essai", { ...send(stream, KEY), duplex: "half" })).status, 413);
});
test("adresse ou méthode inconnue", async t => {
  const call = await start(t, { menusKey: KEY });
  for (const path of ["/", "/api/inconnu", "/api/health/x"]) assert.equal((await call(path)).status, 404);
  assert.equal((await call("/api/essai")).status, 405);
  assert.equal((await call("/api/health", { method: "POST" })).status, 405);
});
