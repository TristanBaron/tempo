import test from "node:test";
import assert from "node:assert/strict";
import { expectedSlots, validateMeal, validateWeek, swapMeals, mealId, readMeals } from "../app/js/meals.js";

import { settings, meal, week } from "./fixtures.mjs";
const M = "2027-01-04";
const at = (w, date, slot, o) => w.map(m => (m.date === date && m.slot === slot ? { ...m, ...o } : m));

test("repas attendus", () => {
  assert.deepEqual(expectedSlots("2027-01-04"), ["matin", "collation", "soir"]);
  assert.deepEqual(expectedSlots("2027-01-09"), ["matin", "midi", "collation", "soir"]);
  assert.equal(week().length, 23);
});
test("semaine correcte", () => assert.deepEqual(validateWeek(week(), settings, M), []));
test("repas manquant", () => assert.equal(validateWeek(week().slice(1), settings, M).some(p => /manque/i.test(p)), true));
test("shake de semaine avec gluten", () => assert.match(validateWeek(at(week(), M, "matin", { tolerance: "gluten" }), settings, M).join(), /shake/i));
test("trop de tolérances, jours consécutifs, même jour", () => {
  const t = (...ds) => ds.reduce((w, [d, s = "soir"]) => at(w, d, s, { tolerance: "lactose" }), week());
  assert.deepEqual(validateWeek(t([M], ["2027-01-06"], ["2027-01-08"]), settings, M), []);
  assert.match(validateWeek(t([M], ["2027-01-05"]), settings, M).join(), /suite/);
  assert.match(validateWeek(t([M], [M, "collation"]), settings, M).join(), /même jour/);
  assert.match(validateWeek(t([M], ["2027-01-06"], ["2027-01-08"], ["2027-01-10"]), settings, M).join(), /4 plats/);
});
test("calories insuffisantes, CROUS compté", () => {
  assert.deepEqual(validateWeek(at(week(), M, "soir", { kcal: 100 }), settings, M), []);
  assert.match(validateWeek(at(week(), M, "soir", { kcal: 99 }), settings, M).join(), /2499 kcal/);
});
test("repas invalide refusé", () => {
  for (const o of [{ ingredients: [] }, { kcal: "beaucoup" }, { title: "" }, { steps: [] }, { slot: "gouter" }, { date: "lundi" }, { tolerance: "peu" },
    { ingredients: [{ name: "Riz", qty: "un peu", unit: "g", aisle: "Épicerie" }] }, { ingredients: [{ name: "Riz", qty: 1, unit: "tasse", aisle: "Épicerie" }] }])
    assert.throws(() => validateMeal(meal(M, "soir", o)), JSON.stringify(o));
  assert.throws(() => validateMeal(null));
});
test("rayon inconnu rangé dans Autres, champs en trop ignorés", () => {
  const m = validateMeal(meal(M, "soir", { html: "<b>", ingredients: [{ name: "Riz", qty: 1, unit: "g", aisle: "Bio" }] }));
  assert.equal(m.ingredients[0].aisle, "Autres"); assert.equal("html" in m, false);
});
test("un plat en double n'a pas d'ingrédients", () => assert.equal(validateMeal(meal(M, "soir", { ingredients: [], batchOf: "2027-01-03_soir" })).ingredients.length, 0));
test("un plat en double doit suivre un repas existant", () =>
  assert.match(validateWeek(at(week(), M, "soir", { batchOf: "2027-01-06_soir" }), settings, M).join(), /double/));
test("échange de deux repas", () => {
  const out = swapMeals(week(), `${M}_soir`, "2027-01-06_soir");
  assert.deepEqual(out.map(m => [mealId(m), m.title]), [["2027-01-06_soir", "soir2027-01-04"], [`${M}_soir`, "soir2027-01-06"]]);
});
test("l'échange suit les plats en double et refuse de manger les restes avant la cuisson", () => {
  const w = at(week(), "2027-01-07", "soir", { batchOf: `${M}_soir`, ingredients: [] });
  assert.equal(swapMeals(w, `${M}_soir`, "2027-01-05_soir").find(m => mealId(m) === "2027-01-07_soir").batchOf, "2027-01-05_soir");
  assert.throws(() => swapMeals(w, `${M}_soir`, "2027-01-08_soir"), /restes/);
});

const ing = name => [{ name, qty: 100, unit: "g", aisle: "Autres" }];
test("étiquette corrigée quand un ingrédient contient du gluten ou du lactose", () => {
  for (const [name, expected] of [["Lait de vache", "lactose"], ["Farine de blé", "gluten"], ["Sauce soja", "gluten"], ["Spaghetti", "gluten"], ["Fromage râpé", "lactose"], ["Beurre", "lactose"], ["Flocon d'avoine", "gluten"], ["Yaourt grec", "lactose"], ["Pain complet", "gluten"],
    ["Lait de coco", "aucune"], ["Crème de soja", "aucune"], ["Yaourt de soja", "aucune"], ["Beurre de cacahuète", "aucune"], ["Purée d'amande", "aucune"], ["Flocon d'avoine sans gluten", "aucune"], ["Farine de sarrasin", "aucune"], ["Pâtes sans gluten", "aucune"],
    ["Boisson avoine", "aucune"], ["Lait d'amande", "aucune"], ["Pâte de curry", "aucune"], ["Nouille de riz", "aucune"], ["Pomme de terre", "aucune"], ["Laitue", "aucune"], ["Tamari sans gluten", "aucune"], ["Fromage sans lactose", "aucune"], ["Galette de sarrasin", "aucune"], ["Yaourt végétal coco", "aucune"], ["Pain sans gluten", "aucune"]])
    assert.equal(validateMeal(meal(M, "soir", { ingredients: ing(name) })).tolerance, expected, name);
});
test("les restes héritent de la tolérance du plat d'origine, et les repas illisibles sont écartés", () => {
  const { meals, invalid } = readMeals([meal(M, "soir", { tolerance: "gluten" }), meal("2027-01-06", "soir", { batchOf: `${M}_soir`, ingredients: [] }), { date: M, slot: "matin", title: "Cassé" }]);
  assert.deepEqual([meals.map(m => m.tolerance), invalid], [["gluten", "gluten"], 1]);
});
test("jours consécutifs à cheval sur deux semaines", () => {
  const w = at(week(), M, "soir", { tolerance: "lactose" });
  assert.match(validateWeek([...w, meal("2027-01-03", "soir", { tolerance: "gluten" })], settings, M).join(), /suite/);
  const end = at(week(), "2027-01-10", "soir", { tolerance: "lactose" });
  assert.match(validateWeek([...end, meal("2027-01-11", "soir", { tolerance: "gluten" })], settings, M).join(), /suite/);
});
