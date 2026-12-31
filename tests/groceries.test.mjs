import test from "node:test";
import assert from "node:assert/strict";
import { groceryList, formatQty } from "../app/js/groceries.js";
const m = (...ingredients) => ({ ingredients });
const i = (name, qty, unit = "pièce", aisle = "Fruits et légumes") => ({ name, qty, unit, aisle });

test("additionne les variantes d'un même nom", () => {
  const [a] = groceryList([m(i("Banane", 2)), m(i("bananes", 3))]);
  assert.equal(a.items.length, 1); assert.equal(a.items[0].qty, 5);
});
test("unités séparées, rayons dans l'ordre", () => {
  const l = groceryList([m(i("Riz", 200, "g", "Épicerie"), i("Pomme", 1), i("Pommes", 150, "g"))]);
  assert.deepEqual(l.map(a => [a.aisle, a.items.length]), [["Fruits et légumes", 2], ["Épicerie", 1]]);
});
test("un même produit classé dans deux rayons reste sur une ligne", () =>
  assert.equal(groceryList([m(i("Œufs", 2, "pièce", "Œufs et frais")), m(i("oeuf", 1, "pièce", "Autres"))]).length, 1));
test("clé utilisable comme nom de champ", () => assert.match(groceryList([m(i("Crème de soja (20 cl)", 1))])[0].items[0].key, /^[a-z0-9-]+$/));
test("quantités lisibles", () => {
  assert.deepEqual([formatQty(1500, "g"), formatQty(250, "ml"), formatQty(1000, "ml"), formatQty(0.5, "pièce")], ["1,5 kg", "250 ml", "1 l", "0,5"]);
  assert.deepEqual([0.1 + 0.2, 2.5, 9.96, 12.4, 999.7].map(q => formatQty(q, "g")), ["0,3 g", "2,5 g", "10 g", "12 g", "1 kg"]);
});

test("mots de liaison ignorés, mais « sans gluten » reste distinct", () => {
  assert.equal(groceryList([m(i("Lait de coco", 1)), m(i("lait coco", 1)), m(i("Avocat", 1)), m(i("Avocats mûrs", 1))])[0].items.length, 2);
  assert.equal(groceryList([m(i("Pain", 1)), m(i("Pain sans gluten", 1))])[0].items.length, 2);
});
test("pâté et pâtes : deux produits, au singulier comme au pluriel", () => {
  const list = groceryList([m(i("Pâtes", 200, "g"), i("Pâte", 100, "g"), i("Pâté", 50, "g"), i("pâtés", 30, "g"), i("Pâte brisée", 1))])[0].items;
  assert.deepEqual(list.map(x => [x.name, x.qty]).sort((a, b) => b[1] - a[1]), [["Pâtes", 300], ["Pâté", 80], ["Pâte brisée", 1]]); assert.equal(new Set(list.map(x => x.key)).size, 3);
});
