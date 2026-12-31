import test from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../app/js/dates.js";
import { conflicts, repeats, sessionsOn, stopSeries } from "../app/js/sport.js";

const s = { id: "s", date: "2027-01-04", time: "11:00", minutes: 60, weekly: true, doneDates: [], skippedDates: ["2027-01-18"] };
const c = (start, end) => ({ date: "2027-01-04", start, end });

test("séance hebdomadaire", () => {
  assert.equal(sessionsOn([s], "2027-01-11").length, 1);
  assert.equal(sessionsOn([s], "2027-01-18").length, 0);
  assert.equal(sessionsOn([s], "2027-01-12").length, 0);
  assert.equal(sessionsOn([s], "2026-12-28").length, 0);
});
test("séance unique", () => assert.equal(sessionsOn([{ ...s, weekly: false }], "2027-01-11").length, 0));
test("séances triées par heure", () =>
  assert.deepEqual(sessionsOn([s, { ...s, id: "t", time: "08:00" }], "2027-01-04").map(x => x.id), ["t", "s"]));
test("chevauchement avec un cours", () => {
  for (const course of [c("09:15", "11:45"), c("11:30", "12:30"), c("11:15", "11:30"), c("08:00", "18:00")]) assert.equal(conflicts(s, "2027-01-04", [course]).length, 1);
  assert.equal(conflicts(s, "2027-01-04", [c("09:00", "11:00"), c("12:00", "13:00")]).length, 0);
  assert.equal(conflicts(s, "2027-01-11", [c("09:15", "11:45")]).length, 0);
});
test("série arrêtée à une date", () => {
  assert.equal(sessionsOn([{ ...s, until: "2027-01-25" }], "2027-01-11").length, 1);
  assert.equal(sessionsOn([{ ...s, until: "2027-01-25" }], "2027-01-25").length, 0);
});
test("arrêter une série : seules les séances faites restent après cette date", () => {
  const days = Array.from({ length: 90 }, (_, i) => addDays("2027-01-01", i)), done = (...doneDates) => ({ ...s, doneDates });
  const stop = (serie, date) => { const left = stopSeries(serie, date); return left ? days.filter(d => sessionsOn([{ ...serie, ...left }], d).length) : "supprimée"; };
  assert.deepEqual(stop(s, "2027-01-25"), ["2027-01-04", "2027-01-11"]);
  assert.equal(stop(s, "2027-01-04"), "supprimée");
  assert.deepEqual(stop(done("2027-01-04"), "2027-01-04"), ["2027-01-04"]);
  assert.deepEqual(stop(done("2027-01-04", "2027-01-11"), "2027-01-11"), ["2027-01-04", "2027-01-11"]);
  assert.deepEqual(stop(done("2027-02-01"), "2027-01-11"), ["2027-01-04", "2027-02-01"]);
  assert.equal(stop(done("2027-01-18"), "2027-01-04"), "supprimée"); // faite puis annulée : elle ne revient pas
  assert.deepEqual(stop({ ...done("2027-01-25"), until: "2027-01-19" }, "2027-01-11"), ["2027-01-04"]); // déjà arrêtée avant
});
test("dernière séance d'une série arrêtée : plus de répétition", () => {
  assert.deepEqual(["2027-01-04", "2027-01-11"].map(d => repeats({ ...s, until: "2027-01-12" }, d)), [true, false]);
  assert.equal(repeats({ ...s, until: "2027-01-11" }, "2027-01-04"), false); // arrêtée à la séance suivante
  assert.deepEqual([repeats(s, "2027-01-11"), repeats({ ...s, weekly: false }, "2027-01-04")], [true, false]);
});
