import test from "node:test";
import assert from "node:assert/strict";
import { suggestKcal } from "../app/js/weight.js";
const s = { kcalTarget: 3000, kcalMin: 2500 }, T = "2027-01-18";
const w = (...kgs) => kgs.map((kg, i) => ({ date: `2027-01-${String(4 + 7 * i).padStart(2, "0")}`, kg }));
const change = (...a) => suggestKcal(...a).change;

test("prise trop lente", () => assert.equal(change(w(70, 70.1, 70.2), s, T), 200));
test("prise dans l'objectif, bornes comprises", () => {
  assert.equal(change(w(70, 70.3, 70.5), s, T), 0); assert.equal(change(w(70, 70.5, 71), s, T), 0);
});
test("prise trop rapide", () => assert.equal(change(w(70, 70.7, 71.4), s, T), -200));
test("jamais sous le minimum", () => assert.equal(change(w(70, 70.7, 71.4), { ...s, kcalTarget: 2600 }, T), 0));
test("moins de 14 jours de données", () => assert.equal(change(w(70, 70), s, T), 0));
test("données anciennes ignorées", () => assert.equal(change(w(70, 70, 70), s, "2027-03-01"), 0));
test("repart de zéro après un ajustement", () => assert.equal(change(w(70, 70, 70), { ...s, kcalChangedAt: "2027-01-10" }, T), 0));
test("perte de poids : dite comme telle", () => {
  const r = suggestKcal(w(71, 70.5, 70), s, T); assert.equal(r.change, 200); assert.match(r.reason, /-0,5 kg par semaine, tu perds du poids/); assert.doesNotMatch(r.reason, /lent/);
});
