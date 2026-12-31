import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./harness.mjs";
import { meal, settings as numbers, week } from "./fixtures.mjs";
import { createApp } from "../server/app.js";
import { mealId } from "../app/js/meals.js";

const KEY = "k".repeat(40), M = "2027-01-04", SITE = "https://tempo.exemple", FRIDAY = "2027-01-01T10:45:00Z";
const settings = { ...numbers, minutesWeekday: 30, criteria: "Critères de test" };
const spare = (slot, o = {}) => { const { date, ...rest } = meal(M, slot, { title: "Remplaçant " + slot }); return { ...rest, weekend: false, ...o }; };
const spares = () => [spare("soir"), spare("soir", { title: "Autre soir" }), spare("collation"), spare("matin"), spare("matin", { weekend: true }), spare("midi", { weekend: true })];
const at = (date, slot, o) => week().map(m => (m.date === date && m.slot === slot ? { ...m, ...o } : m));
const wheat = [{ name: "Pâtes", qty: 100, unit: "g", aisle: "Épicerie" }];

async function start(t, { docs = { "settings/meals": settings }, now = FRIDAY } = {}) {
  const s = await startServer({ docs }), app = createApp({ db: s.db, publicUrl: SITE, menusKey: KEY, now: () => new Date(now), log: assert.fail });
  const server = http.createServer(app).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(() => { server.closeAllConnections(); server.close(); s.close(); });
  const call = async (path, init) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, init); return { status: r.status, body: await r.json() }; };
  const headers = { "X-Tempo-Key": KEY };
  return { db: s.db, call, cookie: s.cookie, get: (q = "suivante") => call("/api/menus?semaine=" + q, { headers }),
    post: (o = {}) => call("/api/menus", { method: "POST", headers, body: JSON.stringify({ monday: M, meals: week(), spares: spares(), ...o }) }) };
}

test("semaine valide : 23 repas et 6 remplaçants enregistrés en un seul lot", async t => {
  const { db, post } = await start(t), before = db.sync({ since: 0, ops: [] }).rev;
  assert.deepEqual(await post({ meals: week().map(m => ({ ...m, favorite: true })) }), { status: 201, body: { monday: M, count: 23 } });
  assert.equal(db.sync({ since: 0, ops: [] }).rev, before + 1);
  assert.equal(db.list("meals").length, 23);
  assert.equal(db.list("meals").some(m => "favorite" in m), false);
  const list = db.list("spares");
  assert.deepEqual(list.map(s => [s.slot, s.weekend]), [["soir", false], ["soir", false], ["collation", false], ["matin", false], ["matin", true], ["midi", true]]);
  for (const s of list) { assert.equal(s.expires, "2027-01-29"); for (const k of ["date", "batchOf", "favorite"]) assert.equal(k in s, false); }
});

for (const [name, body, ...expected] of [
  ["repas manquant", { meals: week().slice(1) }, /il manque le repas « matin »/],
  ["repas en trop, le midi au CROUS", { meals: [...week(), meal(M, "midi")] }, /2027-01-04_midi.*pas prévu/],
  ["repas d'une autre semaine", { meals: [...week(), meal("2027-01-11", "soir")] }, /2027-01-11_soir.*pas prévu/],
  ["doublon", { meals: [...week(), meal(M, "soir")] }, /2027-01-04_soir.*deux fois/],
  ["champ invalide", { meals: at(M, "soir", { kcal: "beaucoup" }) }, /2027-01-04_soir.*kcal/],
  ["repas illisible", { meals: [...week(), null] }, /Repas 24.*format/],
  ["gluten un jour de CROUS", { meals: at(M, "soir", { tolerance: "gluten" }) }, /un jour de CROUS/],
  ["pâtes étiquetées « aucune » un jour de CROUS", { meals: at(M, "soir", { ingredients: wheat }) }, /contient du gluten, un jour de CROUS/],
  ["deux plats tolérés le week-end", { meals: at("2027-01-09", "soir", { ingredients: wheat }).map(m => (mealId(m) === "2027-01-10_soir" ? { ...m, tolerance: "lactose" } : m)) }, /Week-end : 2 plats/],
  ["journée sous le minimum", { meals: at(M, "soir", { kcal: 99 }) }, /2499 kcal/],
  ["reste d'un plat absent", { meals: at(M, "soir", { batchOf: "2026-12-31_soir", ingredients: [] }) }, /plat en double/],
  ["reste avant son plat", { meals: at(M, "soir", { batchOf: "2027-01-06_soir", ingredients: [] }) }, /plat en double/],
  ["plat démesuré", { meals: at(M, "soir", { steps: ["é".repeat(20000)] }) }, /2027-01-04_soir.*trop long/],
  ["repas absents", { meals: undefined }, /meals/],
  ["remplaçants absents", { spares: undefined }, /spares/],
  ["cinq remplaçants", { spares: spares().slice(1) }, /Remplaçants.*2 soir/],
  ["remplaçant en trop", { spares: [...spares(), spare("collation")] }, /Remplaçants/],
  ["matin de week-end manquant", { spares: spares().map(s => ({ ...s, weekend: false })) }, /Remplaçants/],
  ["remplaçant avec gluten", { spares: [spare("soir", { ingredients: wheat }), ...spares().slice(1)] }, /Remplaçant 1.*gluten/],
  ["remplaçant annoncé avec lactose", { spares: [spare("soir", { tolerance: "lactose" }), ...spares().slice(1)] }, /Remplaçant 1.*lactose/],
  ["dîner de remplacement trop long", { spares: [spare("soir", { minutes: 31 }), ...spares().slice(1)] }, /Remplaçant 1.*31 min.*30/],
  ["remplaçant sans ingrédients", { spares: [spare("soir", { ingredients: [], batchOf: M + "_soir" }), ...spares().slice(1)] }, /Remplaçant 1.*ingrédients/],
  ["tout à la fois", { meals: at(M, "soir", { kcal: 99, tolerance: "gluten" }), spares: [] }, /2499 kcal/, /jour de CROUS/, /Remplaçants/],
]) test("refusé sans rien écrire : " + name, async t => {
  const { db, post } = await start(t), r = await post(body);
  assert.equal(r.status, 422);
  for (const re of expected) assert.ok(r.body.problems.some(p => re.test(p)), r.body.problems.join("\n"));
  assert.deepEqual([db.list("meals"), db.list("spares")], [[], []]);
});
test("aucun plat toléré si le réglage vaut 0, un seul sinon", async t => {
  const meals = at("2027-01-09", "soir", { ingredients: wheat }), none = await start(t, { docs: { "settings/meals": { ...settings, toleranceMax: 0 } } }), one = await start(t);
  assert.equal((await none.post({ meals })).status, 422);
  assert.equal((await one.post({ meals })).status, 201);
  assert.equal(one.db.get("meals/2027-01-09_soir").tolerance, "gluten");
});
test("envoi illisible ou qui n'est pas un objet : refusé", async t => {
  const { call } = await start(t), send = body => call("/api/menus", { method: "POST", headers: { "X-Tempo-Key": KEY }, body });
  assert.equal((await send("{")).status, 400);
  for (const body of ["null", "[]", "3"]) assert.equal((await send(body)).status, 422);
});

test("semaine déjà commencée : rien ne change, même avec un seul repas ou un repas abîmé", async t => {
  for (const doc of [meal(M, "soir"), { title: "abîmé" }]) {
    const { db, get, post } = await start(t, { docs: { "settings/meals": settings, [`meals/${M}_soir`]: doc } }), before = db.list("meals");
    assert.deepEqual([(await get()).status, (await post()).status], [409, 409]);
    assert.deepEqual([db.list("meals"), db.list("spares")], [before, []]);
  }
});
test("même envoi répété : déjà enregistré, et les changements faits depuis restent", async t => {
  const { db, post } = await start(t); await post();
  db.write([{ type: "patch", path: `meals/${M}_soir`, data: { favorite: true } }, { type: "remove", path: "spares/" + db.list("spares")[0].id }]);
  const before = db.sync({ since: 0, ops: [] }).rev;
  assert.deepEqual(await post(), { status: 200, body: { monday: M, count: 23 } });
  assert.equal(db.sync({ since: 0, ops: [] }).rev, before);
  assert.equal((await post({ meals: at(M, "soir", { title: "Autre" }) })).status, 409);
});
test("un envoi refusé peut être corrigé puis accepté", async t => {
  const { post } = await start(t), bad = { meals: week().slice(1) };
  assert.deepEqual([(await post(bad)).status, (await post(bad)).status, (await post()).status], [422, 422, 201]);
});

test("semaine en cours ou suivante seulement, à l'heure de Paris", async t => {
  for (const [now, monday, status] of [[FRIDAY, "2026-12-28", 422], [FRIDAY, M, 201], [FRIDAY, "2027-01-11", 422], [FRIDAY, "2027-01-05", 422], [FRIDAY, undefined, 422], ["2027-01-06T10:00:00Z", M, 201],
    ["2027-01-01T23:30:00Z", M, 201], ["2026-12-27T22:30:00Z", M, 422], ["2026-12-27T23:30:00Z", M, 201]]) {
    const { post } = await start(t, { now });
    assert.equal((await post({ monday })).status, status, `${now} ${monday}`);
  }
  for (const [now, next] of [["2027-01-01T23:30:00Z", M], ["2027-01-03T22:30:00Z", M], ["2027-01-03T23:30:00Z", "2027-01-11"]]) assert.equal((await (await start(t, { now })).get()).body.monday, next);
  const { get } = await start(t);
  assert.equal((await get("courante")).body.monday, "2026-12-28");
  assert.equal((await get("autre")).status, 400);
});
test("critères absents ou incomplets : 409, l'app ne contrôlerait rien", async t => {
  for (const docs of [{}, { "settings/meals": { kcalTarget: 3000 } }, { "settings/meals": { ...settings, kcalMin: "3000" } }]) {
    const { get, post } = await start(t, { docs });
    for (const r of [await get(), await post()]) { assert.equal(r.status, 409); assert.match(r.body.error, /[Cc]ritères/); }
  }
});

test("dossier de la semaine : sport, 21 jours de menus et favoris", async t => {
  const session = (o = {}) => ({ workoutId: "w", name: "Haut du corps", date: "2026-12-29", time: "18:30", minutes: 60, weekly: true, doneDates: [], skippedDates: [], ...o });
  const docs = { "settings/meals": settings, "sessions/a": session(), "sessions/b": session({ date: "2026-12-30", skippedDates: ["2027-01-06"] }), "sessions/c": session({ name: "Course", date: "2027-01-08", weekly: false }), "tasks/t": { title: "Privé" }, "weights/2027-01-01": { kg: 70 } };
  for (const [date, slot, o] of [["2026-12-13", "soir", { favorite: true }], ["2026-12-14", "soir", {}], ["2027-01-02", "soir", { title: "Curry" }], ["2027-01-03", "soir", { title: "Curry", favorite: true, batchOf: "2027-01-02_soir", ingredients: [] }]]) docs[`meals/${date}_${slot}`] = meal(date, slot, o);
  const { status, body } = await (await start(t, { docs })).get();
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ["monday", "expected", "settings", "sessions", "history", "favorites"]);
  assert.equal(body.monday, M); assert.deepEqual(body.expected, week().map(mealId)); assert.deepEqual(body.settings, settings);
  assert.deepEqual(body.sessions, [{ date: "2027-01-05", time: "18:30", name: "Haut du corps", minutes: 60 }, { date: "2027-01-08", time: "18:30", name: "Course", minutes: 60 }]);
  assert.deepEqual(body.history, [{ date: "2026-12-14", slot: "soir", title: "soir2026-12-14" }, { date: "2027-01-02", slot: "soir", title: "Curry" }, { date: "2027-01-03", slot: "soir", title: "Curry" }]);
  assert.deepEqual(body.favorites.map(m => [m.title, m.ingredients.length]), [["soir2026-12-13", 1], ["Curry", 1]]); // le reste favori donne sa vraie recette
});
test("remplaçants expirés retirés à la réception, les autres gardés", async t => {
  const { db, post } = await start(t, { docs: { "settings/meals": settings, "spares/vieux": { ...spare("soir"), expires: "2026-12-31" }, "spares/bon": { ...spare("soir"), expires: "2027-01-01" } } });
  await post();
  assert.equal(db.get("spares/vieux"), undefined); assert.ok(db.get("spares/bon")); assert.equal(db.list("spares").length, 7);
});
test("la clé n'ouvre que les menus, et une session d'appareil ne les ouvre pas", async t => {
  const { call, cookie } = await start(t), signed = { Cookie: `tempo=${cookie.value}`, Origin: SITE };
  for (const method of ["GET", "POST"]) assert.equal((await call("/api/menus", { method, headers: signed })).status, 401);
  assert.equal((await call("/api/sync", { method: "POST", headers: { "X-Tempo-Key": KEY, Origin: SITE }, body: "{}" })).status, 401);
});
