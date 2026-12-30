import test from "node:test";
import assert from "node:assert/strict";
import { sessionsOn, conflicts } from "../app/js/sport.js";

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
  assert.equal(conflicts(s, "2027-01-04", [c("09:15", "11:45")]).length, 1);
  assert.equal(conflicts(s, "2027-01-04", [c("09:00", "11:00"), c("12:00", "13:00")]).length, 0);
  assert.equal(conflicts(s, "2027-01-11", [c("09:15", "11:45")]).length, 0);
});
test("série arrêtée à une date", () => {
  assert.equal(sessionsOn([{ ...s, until: "2027-01-25" }], "2027-01-11").length, 1);
  assert.equal(sessionsOn([{ ...s, until: "2027-01-25" }], "2027-01-25").length, 0);
});
