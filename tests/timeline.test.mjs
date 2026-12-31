import test from "node:test";
import assert from "node:assert/strict";
import { freeSlots, hourRange, lanes, mealSlot } from "../app/js/timeline.js";
const it = (time, end, title = time) => ({ time, end, title });

test("heures affichées : 7 h à 21 h, élargies si besoin", () => {
  assert.deepEqual(hourRange([]), [7, 21]); assert.deepEqual(hourRange([it("06:30", "07:00"), it("20:00", "22:10")]), [6, 23]);
  assert.deepEqual(hourRange([it("", "")]), [7, 21]);
});
test("activités qui se chevauchent : côte à côte, les autres en pleine largeur", () => {
  const got = lanes([it("08:00", "10:00"), it("09:00", "11:00"), it("10:00", "10:30"), it("14:00", "15:00")]).map(x => [x.item.time, x.lane, x.of]);
  assert.deepEqual(got, [["08:00", 0, 2], ["09:00", 1, 2], ["10:00", 0, 2], ["14:00", 0, 1]]);
});
test("activité très courte : garde une hauteur lisible sans recouvrir la suivante", () => {
  assert.deepEqual(lanes([it("08:00", "08:10"), it("08:15", "09:00")]).map(x => [x.lane, x.of, x.minutes]), [[0, 2, 30], [1, 2, 45]]);
});
test("activité en toute fin de soirée : remontée pour rester avant minuit", () => {
  assert.deepEqual(lanes([it("23:20", "23:59"), it("23:50", "23:59")]).map(x => [x.start, x.minutes, x.lane]), [[1400, 39, 0], [1410, 30, 1]]);
});
test("temps libres d'au moins une heure entre deux activités", () => {
  assert.deepEqual(freeSlots([it("08:00", "12:00"), it("09:00", "10:00"), it("14:15", "15:00"), it("15:30", "16:00"), it("", "")]), [{ time: "12:00", minutes: 135 }]);
});
test("repas décalé au moment libre le plus proche", () => {
  assert.equal(mealSlot("collation", "16:30", []), "16:30");
  assert.equal(mealSlot("collation", "16:30", [it("14:00", "17:15")]), "17:15");
  assert.equal(mealSlot("midi", "12:30", [it("10:00", "12:45"), it("14:00", "16:00")]), "12:45");
  assert.equal(mealSlot("matin", "07:30", [it("07:45", "09:45")]), "07:15");
  assert.equal(mealSlot("midi", "12:30", [it("08:00", "18:00")]), "12:30");
});
