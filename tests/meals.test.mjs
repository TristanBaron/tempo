import test from "node:test";
import assert from "node:assert/strict";
import { expectedSlots, validateMeal, validateWeek, swapItems, swapMeals, mealId, readMeals } from "../app/js/meals.js";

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
const tolerated = (...list) => list.reduce((w, [date, slot = "soir", tolerance = "lactose"]) => at(w, date, slot, { title: "Plat", tolerance }), week());
test("jours de CROUS : aucun plat avec gluten ou lactose, la tolérance est gardée pour lui", () => {
  for (const date of ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]) for (const slot of ["matin", "collation", "soir"])
    assert.deepEqual(validateWeek(tolerated([date, slot, "gluten"]), settings, M), [`${date} : « Plat » contient du gluten, un jour de CROUS.`]);
  const wheat = at(week(), "2027-01-05", "soir", { title: "Pâtes au thon", ingredients: [{ name: "Pâtes de blé", qty: 140, unit: "g", aisle: "Épicerie" }] });
  assert.deepEqual(validateWeek(readMeals(wheat).meals, settings, M), ["2027-01-05 : « Pâtes au thon » contient du gluten, un jour de CROUS."]); // même annoncé « aucune »
  assert.equal(validateWeek([...tolerated([M]).filter(m => m.date !== "2027-01-06" || m.slot !== "soir"), meal("2027-01-06", "soir", { batchOf: `${M}_soir`, ingredients: [] })], settings, M).length, 2); // les restes aussi
});
test("week-end : un seul plat avec gluten ou lactose, ou aucun selon le réglage", () => {
  const SAT = "2027-01-09", SUN = "2027-01-10", none = { ...settings, toleranceMax: 0 };
  for (const day of [SAT, SUN]) assert.deepEqual(validateWeek(tolerated([day]), settings, M), []);
  for (const second of [[SAT, "midi"], [SUN]]) assert.deepEqual(validateWeek(tolerated([SAT], second), settings, M), ["Week-end : 2 plats avec gluten ou lactose, maximum 1."]);
  assert.deepEqual(validateWeek(tolerated([SAT]), none, M), ["Week-end : 1 plat avec gluten ou lactose, maximum 0."]);
  assert.deepEqual(validateWeek(week(), none, M), []);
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
    ["Boisson avoine", "gluten"], ["Lait d'amande", "aucune"], ["Pâte de curry", "aucune"], ["Nouille de riz", "aucune"], ["Pomme de terre", "aucune"], ["Laitue", "aucune"], ["Tamari sans gluten", "aucune"], ["Fromage sans lactose", "aucune"], ["Galette de sarrasin", "aucune"], ["Yaourt végétal coco", "aucune"], ["Pain sans gluten", "aucune"]])
    assert.equal(validateMeal(meal(M, "soir", { ingredients: ing(name) })).tolerance, expected, name);
});
test("les restes héritent de la tolérance du plat d'origine, et les repas illisibles sont écartés", () => {
  const { meals, invalid } = readMeals([meal(M, "soir", { tolerance: "gluten" }), meal("2027-01-06", "soir", { batchOf: `${M}_soir`, ingredients: [] }), { date: M, slot: "matin", title: "Cassé" }]);
  assert.deepEqual([meals.map(m => m.tolerance), invalid], [["gluten", "gluten"], 1]);
});
test("les semaines voisines ne comptent pas", () => {
  const around = ["2027-01-02", "2027-01-03", "2027-01-11"].map(date => meal(date, "soir", { tolerance: "gluten" }));
  assert.deepEqual(validateWeek([...tolerated(["2027-01-10"]), ...around], settings, M), []);
});
const label = name => validateMeal(meal(M, "soir", { ingredients: [{ name, qty: 1, unit: "g", aisle: "Autres" }] })).tolerance;
const labels = (expected, names) => { for (const name of names) assert.equal(label(name), expected, name); };
test("gluten reconnu dans les pains, pâtes et plats courants", () => labels("gluten", ["Pita", "Naan", "Buns", "Bun à burger", "Pain burger", "Pain au maïs", "Pain aux lentilles", "Pizza", "Pâte à pizza", "Croûtons", "Ramen", "Udon", "Nouilles ramen",
  "Feuilles de filo", "Feuilles de brick", "Pâte feuilletée", "Galette de blé et maïs", "Farine de riz et de blé", "Pâté en croûte", "Fusilli", "Coquillettes", "Cannellonis", "Pâtes complètes", "Bagel", "Focaccia", "Croissant", "Biscottes", "Crêpes", "Poisson pané", "Petit épeautre", "Farine complète", "Gnocchis de pomme de terre", "Pancakes", "Muffins", "Cornflakes", "Surimi", "Nouilles soba", "Lait d'avoine", "Crème d'avoine", "Béchamel"]));
test("lactose reconnu même à côté d'un produit végétal", () => labels("lactose", ["Riz au lait", "Yaourt à la coco", "Yaourt aux amandes", "Yaourt coco", "Chocolat au lait et noisettes", "Chocolat blanc", "Glace vanille", "Crème glacée", "Crème fraîche et lait de coco", "Beurre noisette",
  "Lait de vache et boisson soja", "Gouda", "Roquefort", "Gorgonzola", "Pecorino", "Chantilly", "Faisselle", "Lait demi-écrémé", "Fromage blanc", "Skyr", "Pesto", "Tzatziki", "Panna cotta", "Cancoillotte"]));
test("produits sans gluten ni lactose laissés tranquilles", () => labels("aucune", ["Farine de coco", "Farine d'amande", "Farine de pois chiche", "Farine de blé noir", "Pâté de campagne", "Pâté", "Pâte de miso", "Pâte d'arachide", "Pâtes de lentilles corail", "Pâtes lentilles corail", "Pâtes de riz complet", "Soba de sarrasin", "Pancakes de sarrasin", "Pain de sarrasin", "Pizza sans gluten",
  "Tortillas de maïs", "Galettes de riz", "Vermicelles de riz", "Crêpes de sarrasin", "Pain de mie sans gluten", "Semoule de maïs", "Couscous de maïs", "Lait de coco", "Lait coco", "Crème de marrons", "Crème de coco", "Beurre d'amande", "Beurre de noisettes",
  "Yaourt au soja", "Yaourt soja vanille", "Yaourt au lait de coco", "Yaourt végétal", "Fromage végétal", "Chocolat au lait d'amande", "Haricots beurre", "Sucre glace", "Glaçons", "Noix de Saint-Jacques", "Riz", "Panais", "Laitue", "Lait sans lactose", "Fécule de maïs", "Chocolat noir"]));
test("repas déplacé vers un jour sans plat : l'ancien est retiré, ses restes suivent", () => {
  const twin = "2027-01-08_soir", w = at(week(), "2027-01-08", "soir", { batchOf: `${M}_soir`, ingredients: [] }).filter(m => mealId(m) !== "2027-01-06_soir");
  const items = swapItems(w, `${M}_soir`, "2027-01-06_soir");
  assert.deepEqual(items.map(i => [i.type, i.path]).sort(), [["put", "meals/2027-01-06_soir"], ["put", "meals/" + twin], ["remove", `meals/${M}_soir`]]);
  assert.equal(items.find(i => i.path.endsWith(twin)).data.batchOf, "2027-01-06_soir");
  assert.throws(() => swapItems(w, `${M}_soir`, "2027-01-09_soir"), /restes/);
});
test("deux repas échangés : rien n'est retiré", () => assert.deepEqual(swapItems(week(), `${M}_soir`, "2027-01-06_soir").map(i => i.type), ["put", "put"]));
test("repas à une date impossible : illisible, sans bloquer les autres", () => {
  const { meals, invalid } = readMeals([meal(M, "soir"), ...["2027-99-99", "2027-02-30", "20270-01-05"].map(d => meal(d, "soir"))]);
  assert.deepEqual([meals.length, invalid], [1, 3]);
});
test("plat resservi le même jour : seulement après avoir été cuisiné", () => {
  const twin = (slot, from, date = M) => validateWeek(at(week(), date, slot, { batchOf: `${date}_${from}`, ingredients: [] }), settings, M).filter(p => /double/.test(p)).length;
  assert.deepEqual([twin("collation", "matin"), twin("soir", "collation"), twin("soir", "matin"), twin("collation", "midi", "2027-01-09")], [0, 0, 0, 0]);
  assert.deepEqual([twin("matin", "collation"), twin("collation", "soir"), twin("midi", "collation", "2027-01-09")], [1, 1, 1]);
  const w = at(week(), "2027-01-06", "collation", { batchOf: `${M}_matin`, ingredients: [] });
  assert.equal(swapMeals(w, `${M}_matin`, "2027-01-06_matin").find(m => m.batchOf).batchOf, "2027-01-06_matin"); assert.throws(() => swapMeals(w, `${M}_matin`, "2027-01-07_matin"), /restes/);
});
