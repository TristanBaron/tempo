import test from "node:test";
import assert from "node:assert/strict";
import { progress, spotlight, timing } from "../app/js/next.js";
const items = [{ title: "Shake", time: "07:30", end: "08:00" }, { title: "Cours", time: "09:15", end: "11:45" }, { title: "Dîner", time: "19:30", end: "20:15" }];

test("ce qui est en cours passe en premier", () => {
  const f = spotlight(items, "10:30"); assert.equal(f.title, "Cours"); assert.equal(timing(f, "10:30"), "En cours jusqu'à 11:45");
});
test("sinon, le prochain moment de la journée", () => {
  const f = spotlight(items, "08:55"); assert.equal(f.title, "Cours"); assert.equal(timing(f, "08:55"), "Dans 20 min");
  assert.equal(timing(spotlight(items, "12:00"), "12:00"), "À 19:30");
});
test("deux activités en même temps : la dernière commencée", () => assert.equal(spotlight([...items, { title: "Sport", time: "10:00", end: "11:00" }], "10:30").title, "Sport"));
test("journée terminée", () => assert.equal(spotlight(items, "23:00"), null));
test("avancement", () => {
  assert.equal(progress(items[1], "10:30"), 0.5); assert.equal(progress(items[1], "08:00"), 0); assert.equal(progress(items[1], "12:00"), 1);
  assert.equal(progress({ time: "", end: "" }, "12:00"), 0);
});
test("un cours passe avant un repas prévu au même moment", () => {
  assert.equal(spotlight([{ title: "Anglais", time: "07:00", end: "09:00", kind: "cours" }, { title: "Shake", time: "07:30", end: "08:15", kind: "repas" }], "08:00").title, "Anglais");
});
test("journée entière : montrée en journée quand rien d'autre n'est prévu", () => {
  const day = { title: "Projet", time: "", end: "", kind: "cours" }, early = { title: "Footing", time: "06:00", end: "07:00" };
  assert.equal(spotlight([day], "08:00").title, "Projet"); assert.equal(timing(day, "08:00"), "Toute la journée"); assert.equal(spotlight([day, early], "08:00").title, "Projet");
  assert.equal(spotlight([day, ...items], "08:55").title, "Cours"); assert.equal(spotlight([day, early], "18:00"), null);
});
