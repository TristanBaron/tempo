import test from "node:test";
import assert from "node:assert/strict";
import { courseWeek } from "../app/js/courses.js";
import { statusText, whenRead } from "../app/js/ui/status.js";

const at = new Date("2027-01-05T07:00:00Z"), say = (state, pending, tried = true, lastSync = at) => statusText({ state, pending, lastSync }, tried);
test("ligne d'état", () => {
  assert.equal(say("ok", 0), "À jour, 08:00");
  assert.equal(say("ok", 2), "Envoi…");
  assert.equal(say("saving", 1), "Enregistrement…");
  assert.equal(say("offline", 0), "Hors ligne");
  assert.equal(say("offline", 1), "Hors ligne, 1 modification en attente");
  assert.equal(say("offline", 3), "Hors ligne, 3 modifications en attente");
  assert.equal(say("login", 0), "Reconnecte-toi");
  assert.equal(say("login", 1), "Reconnecte-toi, 1 modification en attente");
  assert.equal(say("offline", 0, false), "Synchronisation…");
});
test("moment d'une lecture", () => {
  assert.equal(whenRead(at, "2027-01-05"), "à 08:00");
  assert.equal(whenRead(at, "2027-01-06"), "hier à 08:00");
  assert.equal(whenRead(at, "2027-01-09"), "mardi 5 janvier à 08:00");
  assert.equal(whenRead(new Date("2027-01-04T23:30:00Z"), "2027-01-05"), "à 00:30");
});
test("cours d'une semaine", () => {
  const c = (date, start) => ({ id: date + start, date, start }), docs = [{ id: "2027-01-04", courses: [c("2027-01-05", "10:00"), c("2027-01-04", "13:00"), c("2027-01-05", "08:00")] }];
  const ok = courseWeek(docs, { readAt: "2027-01-05T07:00:00Z", error: null }, "2027-01-04");
  assert.deepEqual(ok.courses.map(x => x.id), ["2027-01-0413:00", "2027-01-0508:00", "2027-01-0510:00"]);
  assert.deepEqual([ok.readAt, ok.error], [at, null]);
  assert.deepEqual(courseWeek(docs, { readAt: "2027-01-05T07:00:00Z", error: null }, "2027-01-11").courses, []);
  assert.match(courseWeek([], null, "2027-01-04").error, /pas encore arrivés/);
  assert.equal(courseWeek(docs, { readAt: null, error: "Panne." }, "2027-01-04").error, "Panne.");
});
