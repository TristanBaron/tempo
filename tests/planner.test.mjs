import assert from "node:assert/strict";
import { test } from "node:test";
import { applyItem } from "../app/js/ops.js";
import { arrange, courseNames, newParts, partsOf, partsOn, resize, split } from "../app/js/planner.js";

const TODAY = "2027-01-05", at = n => `2027-01-${String(n).padStart(2, "0")}`; // un mardi
const course = (date, start, end, subject = "Anglais") => ({ id: date + start, date, start, end, subject, type: "TD", room: "A1" });
const ctx = (courses = [], o = {}) => ({ courseDocs: [{ id: "2027-01-04", courses }], sessions: [], today: TODAY, time: "08:00", ...o });
const task = (id, minutes, o = {}) => ({ id, title: id, done: false, createdAt: 1, due: null, minutes, parts: newParts(minutes), ...o });
// Applique le placement, comme le fait l'app.
const placed = (tasks, c) => { const moves = arrange(tasks, c); return tasks.map(t => (moves[t.id] ? applyItem(t, { type: "patch", data: { parts: moves[t.id] } }) : t)); };
const minutes = t => +t.slice(0, 2) * 60 + +t.slice(3);
const spans = t => partsOf(t).map(p => [p.date, minutes(p.time), minutes(p.time) + p.minutes]);
const overlap = ([d, a, b], [e, c, f]) => d === e && a < f && b > c;

test("durée partagée en créneaux d'une heure au plus", () => {
  for (const [total, parts] of [[30, [30]], [60, [60]], [90, [45, 45]], [120, [60, 60]], [180, [60, 60, 60]], [100, [50, 50]]]) assert.deepEqual(split(total), parts);
});
test("trois heures avant vendredi : trois jours différents, avant la date limite", () => {
  const [t] = placed([task("a", 180, { due: at(8) })], ctx()), days = partsOf(t).map(p => p.date);
  assert.deepEqual(days, [at(5), at(6), at(7)]);
});
test("échéance lointaine : créneaux répartis, pas tous au début", () => {
  const [t] = placed([task("a", 180, { due: at(17) })], ctx()), days = partsOf(t).map(p => +p.date.slice(8));
  assert.ok(days[0] <= 7 && days[2] >= 12 && days[2] < 17, String(days));
});
test("jamais sur un cours, le sport, un repas ou un autre créneau ; entre 9 h et 21 h ; pause autour des cours", () => {
  const courses = [5, 6, 7].flatMap(d => [course(at(d), "08:00", "12:00"), course(at(d), "13:30", "16:30")]), sport = { id: "s", name: "Sport", date: at(5), time: "18:00", minutes: 60, weekly: false };
  const list = placed([task("a", 180, { due: at(8) }), task("b", 180, { due: at(8), createdAt: 2 })], ctx(courses, { sessions: [sport] })), all = list.flatMap(spans);
  assert.equal(all.length, 6);
  for (const [i, s] of all.entries()) {
    assert.ok(s[1] >= 540 && s[2] <= 1260, String(s)); assert.ok(!all.some((o, j) => j > i && overlap(s, o)));
    for (const c of courses) assert.ok(!overlap(s, [c.date, minutes(c.start) - 15, minutes(c.end) + 15]), String(s));
    assert.ok(!overlap(s, [at(5), 1080 - 15, 1140 + 15]), String(s));
  }
});
test("déjà placé et toujours possible : rien ne bouge, même quand l'heure avance", () => {
  const c = ctx([course(at(5), "08:00", "12:00")]), list = placed([task("a", 180, { due: at(8) }), task("b", 60)], c);
  assert.deepEqual(arrange(list, c), {}); assert.deepEqual(arrange(list, { ...c, time: "20:55" }), {});
});
test("un cours arrive dessus : seul ce créneau bouge", () => {
  const [t] = placed([task("a", 120, { due: at(8) })], ctx()), [first] = partsOf(t), c = ctx([course(first.date, first.time, "12:00")]);
  const moves = arrange([t], c).a; assert.deepEqual(Object.keys(moves), [first.key]);
  assert.deepEqual(arrange(placed([t], c), c), {});
});
test("créneau posé à la main : gardé malgré un cours, replacé seulement s'il est manqué", () => {
  const t = task("a", 60, { parts: { 1: { minutes: 60, done: false, date: at(5), time: "10:00", pinned: true } } }), c = ctx([course(at(5), "10:00", "12:00")]);
  assert.deepEqual(arrange([t], c), {});
  const { 1: moved } = arrange([t], { ...c, today: at(6) }).a; assert.equal(moved.date >= at(6), true); assert.equal(moved.pinned, false);
});
test("créneau manqué : replacé le lendemain, pas le jour même ; fait : jamais touché", () => {
  const [t] = placed([task("a", 120, { due: at(9) })], ctx()), [first] = partsOf(t);
  assert.deepEqual(arrange([t], ctx([], { time: "20:30" })), {});
  assert.deepEqual(Object.keys(arrange([t], ctx([], { today: at(6) })).a), [first.key]);
  const done = applyItem(t, { type: "patch", data: { parts: { [first.key]: { done: true } } } });
  assert.deepEqual(arrange([done], ctx([], { today: at(6) })), {});
});
test("plus de place : dit, sans boucler, puis placé dès qu'une place se libère", () => {
  const full = ctx([course(at(5), "08:00", "21:30"), course(at(6), "08:00", "21:30")]), [t] = placed([task("a", 60, { due: at(6) })], full);
  assert.equal(partsOf(t)[0].date, null); assert.deepEqual(arrange([t], full), {});
  assert.equal(arrange([t], ctx()).a[1].date, at(5));
});
test("jour de la date limite : utilisé en dernier recours, avant le cours concerné", () => {
  const day = [course(at(5), "08:00", "21:30"), course(at(6), "14:00", "16:00")], [t] = placed([task("a", 60, { due: at(6), course: "Anglais" })], ctx(day)), [p] = partsOf(t);
  assert.equal(p.date, at(6)); assert.ok(minutes(p.time) + 60 <= 840);
});
test("aujourd'hui : rien dans le passé ; vacances de l'emploi du temps : journées libres", () => {
  const off = course(at(5), "07:00", "18:00", "Vacances de fin d'année"), [t] = placed([task("a", 60, { due: at(5) })], ctx([off], { time: "14:02" })), [p] = partsOf(t);
  assert.equal(p.date, at(5)); assert.ok(p.time >= "14:15" && p.time < "18:00", p.time);
});
test("tâche en retard : placée dans les deux jours ; tâche faite, sans durée ou ancienne : laissée", () => {
  assert.ok(partsOf(placed([task("a", 60, { due: at(2) })], ctx())[0])[0].date <= at(7));
  assert.deepEqual(arrange([task("a", 60, { done: true }), { id: "b", title: "b", due: at(6), done: false, createdAt: 1 }], ctx()), {});
});
test("durée changée : le travail fait est gardé, le reste est refait", () => {
  const [t] = placed([task("a", 120)], ctx()), half = applyItem(t, { type: "patch", data: { parts: { 1: { done: true } } } });
  assert.deepEqual(resize(half, 120), {});
  const more = applyItem(half, { type: "patch", data: { minutes: 180, parts: resize(half, 180) } });
  assert.deepEqual([partsOf(more).length, partsOf(more).filter(p => p.done).length, partsOf(more).reduce((n, p) => n + p.minutes, 0)], [3, 1, 180]);
  const none = applyItem(half, { type: "patch", data: { minutes: null, parts: resize(half, null) } }); assert.deepEqual(partsOn([none], at(5)), []);
});
test("créneaux d'un jour : numérotés ; ceux d'une tâche finie disparaissent s'ils ne sont pas faits", () => {
  const [t] = placed([task("a", 120, { due: at(7) })], ctx()), [one] = partsOn([t], at(5));
  assert.deepEqual([one.rank, one.total, one.task.id], [1, 2, "a"]); assert.deepEqual(partsOn([{ ...t, done: true }], at(5)), []);
});
test("noms des cours : sans doublon, triés, sans les vacances", () => {
  assert.deepEqual(courseNames([{ id: "x", courses: [course(at(5), "08:00", "09:00", "Réseaux"), course(at(6), "08:00", "09:00"), course(at(6), "10:00", "11:00"), course(at(7), "", "", "Férié")] }]), ["Anglais", "Réseaux"]);
});
