import test from "node:test";
import assert from "node:assert/strict";
import { mondayOf, addDays, weekDays, todayParis, formatDay, isDate } from "../app/js/dates.js";

test("la semaine peut chevaucher deux années", () => {
  assert.equal(mondayOf("2027-01-03"), "2026-12-28");
  assert.equal(mondayOf("2026-12-28"), "2026-12-28");
  assert.deepEqual([weekDays("2026-12-28")[0], weekDays("2026-12-28")[6]], ["2026-12-28", "2027-01-03"]);
});
test("addDays traverse le changement d'heure", () => {
  assert.equal(addDays("2027-03-28", 1), "2027-03-29");
  assert.equal(addDays("2027-10-31", 1), "2027-11-01");
});
test("aujourd'hui suit l'heure de Paris", () => {
  assert.equal(todayParis(new Date("2027-01-04T23:30:00Z")), "2027-01-05");
});
test("date impossible : signalée sans erreur", () => {
  for (const bad of ["20270-01-05", "2027-02-30", "2027-13-01", "", "demain", null, undefined]) assert.deepEqual([isDate(bad), formatDay(bad)], [false, "date illisible"], String(bad));
  assert.deepEqual([isDate("2028-02-29"), formatDay("2027-01-05")], [true, "mardi 5 janvier"]);
});
