import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOp } from "../app/js/ops.js";
import { mealId, menusLate, readMeals, validateWeek } from "../app/js/meals.js";
import { lowDays, sparesFor, useSpare } from "../app/js/spares.js";
import { meal, settings, spare, week } from "./fixtures.mjs";

const TODAY = "2027-01-05", soir = d => `2027-01-0${d}_soir`;
// Semaine où le dîner du mercredi 6 nourrit aussi le vendredi 8.
const double = () => week().map(m => (mealId(m) === soir(8) ? { ...m, ingredients: [], batchOf: soir(6) } : m));
const find = (list, id) => list.find(m => mealId(m) === id);
const after = (items, meals) => {
  const docs = new Map(meals.map(m => ["meals/" + mealId(m), m]));
  for (const [path, doc] of applyOp(p => docs.get(p), { items })) if (doc) docs.set(path, doc); else docs.delete(path);
  return [...docs.values()];
};

test("remplaçants proposés : même moment, non expirés, matin du bon genre", () => {
  const list = [spare("a"), spare("b", { expires: "2027-01-04" }), spare("c", { slot: "matin" }), spare("d", { slot: "matin", weekend: true }), spare("e", { expires: TODAY })];
  const ids = (date, slot) => sparesFor(meal(date, slot), list, TODAY).map(s => s.id);
  assert.deepEqual(ids("2027-01-06", "soir"), ["a", "e"]);
  assert.deepEqual(ids("2027-01-06", "matin"), ["c"]);
  assert.deepEqual(ids("2027-01-09", "matin"), ["d"]);
  assert.deepEqual(ids("2027-01-09", "midi"), []);
});
test("remplaçant illisible, ou avec gluten ou lactose repéré : jamais proposé", () => {
  const wheat = [{ name: "Pâtes", qty: 100, unit: "g", aisle: "Épicerie" }];
  assert.deepEqual(sparesFor(meal("2027-01-06", "soir"), [spare("a", { ingredients: wheat }), spare("b", { tolerance: "lactose" }), spare("c", { steps: [] }), { id: "d", slot: "soir", expires: "2027-02-01" }], TODAY), []);
});
test("plat simple : date et moment gardés, favori effacé, remplaçant retiré", () => {
  const w = week().map(m => (mealId(m) === soir(6) ? { ...m, favorite: true } : m)), items = useSpare(find(w, soir(6)), spare("a"), w, TODAY);
  assert.deepEqual(items.map(i => [i.type, i.path]), [["put", "meals/" + soir(6)], ["remove", "spares/a"]]);
  assert.deepEqual(Object.keys(items[0].data).sort(), ["date", "ingredients", "kcal", "minutes", "protein", "slot", "steps", "title", "tolerance"]);
  assert.equal(items[0].data.title, "Remplaçant a"); assert.equal(items[0].data.date, "2027-01-06"); assert.equal(items[0].data.ingredients[0].qty, 150);
});
for (const [name, id] of [["l'original", soir(6)], ["le reste", soir(8)]]) test(`plat en double changé par ${name} : les deux repas suivent`, () => {
  const w = double(), s = spare("a"), copy = structuredClone([w, s]), items = useSpare(find(w, id), s, w, TODAY), all = after(items, w), first = find(all, soir(6)), rest = find(all, soir(8));
  assert.equal(items.length, 3); assert.deepEqual([w, s], copy);
  assert.equal(first.ingredients[0].qty, 300); assert.match(first.steps.at(-1), /Mange une portion.*réfrigérateur.*congélateur/); assert.equal(first.batchOf, undefined);
  assert.deepEqual(rest.ingredients, []); assert.equal(rest.batchOf, soir(6)); assert.equal(rest.minutes, 10); assert.match(rest.steps.join(" "), /la veille.*fumant à cœur/);
  assert.equal(readMeals(all).invalid, 0); assert.deepEqual(validateWeek(all, settings, "2027-01-04"), []);
});
test("deux restes du même plat : trois portions", () => {
  const w = double().map(m => (mealId(m) === soir(9) ? { ...m, ingredients: [], batchOf: soir(6) } : m)), items = useSpare(find(w, soir(9)), spare("a"), w, TODAY);
  assert.equal(items.length, 4); assert.equal(items[0].data.ingredients[0].qty, 450);
});
test("original déjà passé, ou introuvable : seul le reste change, en quantité simple", () => {
  for (const w of [double(), double().filter(m => mealId(m) !== soir(6))]) {
    const items = useSpare(find(w, soir(8)), spare("a"), w, "2027-01-07");
    assert.deepEqual(items.map(i => i.path), ["meals/" + soir(8), "spares/a"]);
    assert.equal(items[0].data.batchOf, undefined); assert.equal(items[0].data.ingredients[0].qty, 150); assert.equal(items[0].data.steps.length, 1);
  }
});
test("journées qui passeraient sous le minimum", () => {
  const w = double(), low = (kcal, more = {}) => lowDays(useSpare(find(w, soir(8)), spare("a", { kcal }), w, TODAY), w, { ...settings, ...more });
  assert.deepEqual(low(1050), []); // 850 + 850 + 700 de CROUS + 1050
  assert.deepEqual(low(50), [{ date: "2027-01-06", kcal: 2450 }, { date: "2027-01-08", kcal: 2450 }]);
  assert.deepEqual(low(1100, { kcalMin: 9000 }), []); // déjà dessous, mais le choix améliore
  assert.deepEqual(lowDays([], w, null), []);
});
test("menus en retard : du vendredi 14 h au dimanche, si la semaine suivante est vide", () => {
  const w = week(), next = [{ date: "2027-01-11" }];
  assert.equal(menusLate("2027-01-08", "13:59", w), false); assert.equal(menusLate("2027-01-08", "14:00", w), true);
  assert.equal(menusLate("2027-01-09", "00:00", w), true); assert.equal(menusLate("2027-01-10", "23:59", []), true);
  assert.equal(menusLate("2027-01-11", "15:00", []), false); assert.equal(menusLate("2027-01-07", "15:00", []), false);
  assert.equal(menusLate("2027-01-09", "10:00", [...w, ...next]), false); assert.equal(menusLate("2027-01-09", "10:00", [{ date: "2027-01-18" }, {}]), true);
});
