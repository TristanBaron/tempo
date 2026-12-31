import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createCourses, fetchCalendar } from "../server/courses.js";
import { openDb } from "../server/db.js";

const vevent = (uid, start, end, o = "SUMMARY:TD - C\r\nLOCATION:Salle A101") => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nDTEND${end}\r\n${o}\r\nEND:VEVENT\r\n`;
const ics = (...e) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + e.join("") + "END:VCALENDAR\r\n";
const course = (uid, day, hour = "08", room = "A101") => vevent(uid, `:${day}T${hour}1500Z`, `:${day}T${hour}4500Z`, `SUMMARY:TD - GI2 INFO Anglais G01\r\nLOCATION:Salle ${room}\r\nDESCRIPTION:MARTIN Claire`);
const LINK = "https://calendrier.exemple/secret.ics", MINUTE = 6e4;

// Mercredi 6 janvier 2027, 8 h à Paris.
function world(t, feed, options = {}) {
  const db = openDb(":memory:"), w = { db, feed, calls: 0, logs: [], at: Date.parse("2027-01-06T07:00:00Z") };
  t.after(() => db.close());
  w.courses = createCourses({ db, icsUrl: LINK, now: () => new Date(w.at), log: l => w.logs.push(l), fetchText: async url => { w.calls++; w.url = url; if (w.feed instanceof Error) throw w.feed; return w.feed; }, ...options });
  w.weeks = () => Object.fromEntries(db.list("courses").map(d => [d.id, d.courses.map(c => c.id)]));
  w.status = () => db.get("status/courses");
  w.rev = id => db.raw.prepare("SELECT rev FROM docs WHERE path = ?").get("courses/" + id)?.rev;
  return w;
}
const START = ics(course("mer", "20270106"), course("jeu", "20270107"), course("loin", "20270112"));

test("cours rangés par semaine, au format de l'app", async t => {
  const w = world(t, START); await w.courses.read();
  assert.deepEqual(w.weeks(), { "2027-01-04": ["mer", "jeu"], "2027-01-11": ["loin"] });
  assert.deepEqual(w.db.get("courses/2027-01-11").courses, [{ id: "loin", date: "2027-01-12", start: "09:15", end: "09:45", type: "TD", subject: "Anglais", room: "A101", teacher: "MARTIN Claire" }]);
  assert.deepEqual(w.status(), { readAt: "2027-01-06T07:00:00.000Z", error: null });
});
test("lecture impossible : cours gardés, erreur claire, heure de la dernière réussite", async t => {
  const w = world(t, START); await w.courses.read(); const before = w.weeks();
  for (const [feed, message] of [[Object.assign(new Error("privé " + LINK)), "Lecture du calendrier impossible."], ["<html>", "Le lien n'a pas renvoyé un calendrier complet."], [START.slice(0, -40), "Le lien n'a pas renvoyé un calendrier complet."], [ics(course("faux", "20270231")), "Calendrier illisible : date inconnue."]]) {
    w.at += 15 * MINUTE; w.feed = feed; await w.courses.read();
    assert.deepEqual(w.weeks(), before); assert.deepEqual(w.status(), { readAt: "2027-01-06T07:00:00.000Z", error: message });
  }
  assert.ok(w.logs.length > 0); assert.ok(!JSON.stringify([w.logs, w.status()]).includes("secret"));
  w.feed = START; await w.courses.read(); assert.equal(w.status().error, null);
});
test("calendrier vide : refusé s'il reste des cours à venir, accepté sinon", async t => {
  const w = world(t, START); await w.courses.read(); w.feed = ics(); await w.courses.read();
  assert.deepEqual([w.weeks()["2027-01-11"], w.status().error], [["loin"], "Calendrier reçu vide : derniers cours conservés."]);
  w.at = Date.parse("2027-02-01T07:00:00Z"); await w.courses.read();
  assert.deepEqual([w.status().error, w.weeks()["2027-01-11"]], [null, ["loin"]]);
  const none = world(t, ics()); await none.courses.read(); assert.deepEqual([none.status().error, none.weeks()], [null, {}]);
});
test("salle modifiée, cours ajouté ou retiré : seules les semaines concernées changent", async t => {
  const w = world(t, START); await w.courses.read(); const [a, b] = [w.rev("2027-01-04"), w.rev("2027-01-11")];
  await w.courses.read(); assert.deepEqual([w.rev("2027-01-04"), w.rev("2027-01-11")], [a, b]);
  w.feed = ics(course("mer", "20270106"), course("jeu", "20270107"), course("loin", "20270112", "08", "B204"), course("neuf", "20270113")); await w.courses.read();
  assert.equal(w.rev("2027-01-04"), a); assert.equal(w.db.get("courses/2027-01-11").courses[0].room, "B204"); assert.deepEqual(w.weeks()["2027-01-11"], ["loin", "neuf"]);
  w.feed = ics(course("mer", "20270106"), course("jeu", "20270107")); await w.courses.read(); assert.deepEqual(w.weeks(), { "2027-01-04": ["mer", "jeu"] });
});
test("jours passés : gardés s'ils disparaissent, complétés s'ils manquaient", async t => {
  const w = world(t, ics(course("lun", "20270104"), course("mer", "20270106"), course("vieux", "20261001"))); await w.courses.read();
  assert.deepEqual(w.weeks(), { "2027-01-04": ["lun", "mer"] });
  w.feed = ics(course("mar", "20270105"), course("lun-bis", "20270104"), course("ven", "20270108")); await w.courses.read();
  assert.deepEqual(w.weeks(), { "2027-01-04": ["lun", "mar", "ven"] });
});
test("heure de Paris au changement d'heure, journée entière, horizon", async t => {
  const w = world(t, ics(vevent("h", ";TZID=Europe/Paris:20270326T080000", ";TZID=Europe/Paris:20270326T090000"), vevent("e", ";TZID=Europe/Paris:20270329T080000", ";TZID=Europe/Paris:20270329T090000"),
    vevent("j", ";VALUE=DATE:20270330", ";VALUE=DATE:20270331"), course("trop", "20290105"))); await w.courses.read();
  assert.deepEqual(w.db.list("courses").flatMap(d => d.courses.map(c => [c.date, c.start])), [["2027-03-26", "08:00"], ["2027-03-29", "08:00"], ["2027-03-30", ""]]);
});
test("lien absent, mal écrit ou en webcal", async t => {
  const none = world(t, START, { icsUrl: undefined }); await none.courses.read(); assert.deepEqual([none.status(), none.calls], [{ readAt: null, error: "Lien des cours non configuré." }, 0]);
  for (const icsUrl of ["pas un lien", "file:///etc/passwd"]) { const bad = world(t, START, { icsUrl }); await bad.courses.read(); assert.deepEqual([bad.status().error, bad.calls], ["Lien des cours invalide.", 0]); }
  const cal = world(t, START, { icsUrl: "webcal://calendrier.exemple/a.ics" }); await cal.courses.read(); assert.equal(cal.url, "https://calendrier.exemple/a.ics");
});
test("actualiser : une lecture par minute au plus, jamais deux à la fois", async t => {
  const w = world(t, START); await Promise.all([w.courses.read(), w.courses.refresh(), w.courses.refresh()]); assert.equal(w.calls, 1);
  w.at += 59e3; await w.courses.refresh(); assert.equal(w.calls, 1);
  w.at += 2e3; await w.courses.refresh(); assert.equal(w.calls, 2);
});
test("panne de la base : ne fait pas tomber le serveur", async t => {
  const w = world(t, START); w.db.raw.exec("CREATE TRIGGER panne BEFORE INSERT ON docs BEGIN SELECT RAISE(ABORT, 'disque'); END");
  await w.courses.read(); assert.ok(w.logs.length > 0);
});
test("téléchargement : code, délai, taille, serveur absent", async t => {
  const server = http.createServer((q, r) => { if (q.url === "/ok") r.end("été"); else if (q.url === "/500") { r.writeHead(500).end(); } else if (q.url === "/gros") { r.on("error", () => {}); for (let i = 0; i < 60; i++) r.write("x".repeat(1000)); r.end(); } else r.write("début"); }).listen(0, "127.0.0.1");
  await once(server, "listening"); const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await fetchCalendar(base + "/ok"), "été");
  await assert.rejects(fetchCalendar(base + "/500"), { message: "Lecture du calendrier impossible : code 500." });
  await assert.rejects(fetchCalendar(base + "/lent", { timeout: 80 }), { message: "Le calendrier n'a pas répondu à temps." });
  await assert.rejects(fetchCalendar(base + "/gros", { limit: 20e3 }), { message: "Calendrier trop volumineux." });
  server.closeAllConnections(); server.close(); await once(server, "close");
  await assert.rejects(fetchCalendar(base + "/ok"), { message: "Calendrier injoignable." });
});
const seen = w => w.db.list("courses").flatMap(d => d.courses.map(c => `${d.id} ${c.date} ${c.start}-${c.end}`));
test("journées entières à la suite : chaque jour affiché, dans la bonne semaine", async t => {
  const w = world(t, ics(vevent("p", ";VALUE=DATE:20270108", ";VALUE=DATE:20270112"))); await w.courses.read();
  assert.deepEqual(seen(w), ["2027-01-04 2027-01-08 -", "2027-01-04 2027-01-09 -", "2027-01-04 2027-01-10 -", "2027-01-11 2027-01-11 -"]);
  const ids = w.db.list("courses").flatMap(d => d.courses.map(c => c.id)); assert.equal(new Set(ids).size, 4); assert.equal(ids[0], "p");
});
test("événement commencé avant aujourd'hui : visible les jours restants", async t => {
  const w = world(t, ics(vevent("s", ";VALUE=DATE:20261101", ";VALUE=DATE:20270109"))); await w.courses.read();
  assert.deepEqual(w.db.list("courses").flatMap(d => d.courses.map(c => c.date)).filter(d => d >= "2027-01-06"), ["2027-01-06", "2027-01-07", "2027-01-08"]);
});
test("cours sur plusieurs jours ou après minuit : partagé par jour", async t => {
  const w = world(t, ics(vevent("n", ":20270106T210000Z", ":20270107T000000Z"), vevent("m", ":20270111T080000Z", ":20270113T160000Z"), vevent("z", ":20270114T210000Z", ":20270114T230000Z"))); await w.courses.read();
  assert.deepEqual(seen(w).map(x => x.slice(11)), ["2027-01-06 22:00-23:59", "2027-01-07 00:00-01:00", "2027-01-11 09:00-23:59", "2027-01-12 -", "2027-01-13 00:00-17:00", "2027-01-14 22:00-23:59"]);
});
test("journée entière au changement d'heure : un seul jour ; événement sans fin raisonnable : limité", async t => {
  const w = world(t, ics("BEGIN:VEVENT\r\nUID:h\r\nDTSTART;VALUE=DATE:20270328\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:k\r\nDTSTART;VALUE=DATE:20271031\r\nEND:VEVENT\r\n", vevent("m", ";VALUE=DATE:20270107", ";VALUE=DATE:20270107"))); await w.courses.read();
  assert.deepEqual(seen(w).map(x => x.slice(11)), ["2027-01-07 -", "2027-03-28 -", "2027-10-31 -"]);
  const big = world(t, ics(vevent("x", ";VALUE=DATE:00010101", ";VALUE=DATE:99990101"))), begun = Date.now(); await big.courses.read();
  assert.equal(seen(big).length, 2 + 28 + 500); assert.ok(Date.now() - begun < 3000); // mercredi : deux jours depuis lundi
});
test("durée à la place de la fin : bonne heure de fin", async t => {
  const w = world(t, ics("BEGIN:VEVENT\r\nUID:d\r\nDTSTART:20270107T080000Z\r\nDURATION:PT3H\r\nEND:VEVENT\r\n")); await w.courses.read(); assert.deepEqual(seen(w), ["2027-01-04 2027-01-07 09:00-12:00"]);
});
test("cours terminé aujourd'hui puis retiré du calendrier : gardé ; cours à venir annulé ou déplacé : non", async t => {
  const all = [course("matin", "20270106", "08"), course("bouge", "20270106", "09"), course("soir", "20270106", "17"), course("demain", "20270107")], w = world(t, ics(...all)); await w.courses.read();
  w.at = Date.parse("2027-01-06T12:00:00Z"); w.feed = ics(course("bouge", "20270108", "09"), course("demain", "20270107")); await w.courses.read();
  assert.deepEqual(w.weeks(), { "2027-01-04": ["matin", "demain", "bouge"] });
  await w.courses.read(); assert.deepEqual(w.weeks(), { "2027-01-04": ["matin", "demain", "bouge"] });
});
test("dernier cours de l'année terminé, calendrier vide : accepté", async t => {
  const w = world(t, ics(course("dernier", "20270106"))); await w.courses.read(); w.feed = ics(); await w.courses.read(); assert.match(w.status().error, /vide/);
  w.at = Date.parse("2027-01-06T12:00:00Z"); await w.courses.read(); assert.deepEqual([w.status().error, w.weeks()], [null, { "2027-01-04": ["dernier"] }]);
});
const read = async (w, at, ...events) => { w.at = Date.parse(`2027-01-${at}:00Z`); w.feed = ics(...events); await w.courses.read(); assert.equal(w.status().error, null); return seen(w).map(x => x.slice(11)); };
test("identifiants différents à chaque lecture : un cours terminé apparaît une seule fois, le jour même et les suivants", async t => {
  const w = world(t);
  for (const at of ["06T07:00", "06T09:00", "06T09:15", "06T20:00", "07T07:00", "07T09:00", "07T09:15", "08T07:00"])
    assert.deepEqual(await read(w, at, course("a" + at, "20270106"), course("b" + at, "20270107")), ["2027-01-06 09:15-09:45", "2027-01-07 09:15-09:45"], at);
});
test("identifiants différents à chaque lecture : cours terminé puis retiré gardé, cours en cours ou à venir fidèles au calendrier", async t => {
  const w = world(t); await read(w, "06T07:00", course("1", "20270106"), course("2", "20270106", "12"), course("3", "20270106", "17"), course("4", "20270107"));
  for (const n of [5, 7]) assert.deepEqual(await read(w, "06T12:30", course(`${n}`, "20270106", "16"), course(`${n + 1}`, "20270107", "08", "B204")), ["2027-01-06 09:15-09:45", "2027-01-06 17:15-17:45", "2027-01-07 09:15-09:45"]);
  assert.deepEqual(w.db.get("courses/2027-01-04").courses.map(c => c.room), ["A101", "A101", "B204"]);
});
test("cours terminés à la même heure : distingués par leur type et leur matière", async t => {
  const w = world(t), others = n => [course("tp" + n, "20270106").replace("TD", "TP"), course("es" + n, "20270106").replace("Anglais", "Espagnol")];
  await read(w, "06T07:00", course("td", "20270106"), ...others(1)); await read(w, "06T12:00", ...others(2));
  assert.deepEqual(w.db.get("courses/2027-01-04").courses.map(c => c.type + " " + c.subject).sort(), ["TD Anglais", "TD Espagnol", "TP Anglais"]);
});
test("même identifiant pour deux séances du jour : la première, terminée puis retirée, reste quoi que deviennent les suivantes", async t => {
  const w = world(t), a = hour => course("a", "20270106", hour); await read(w, "06T07:00", a("08"), a(14));
  for (const [at, ...hours] of [["06T12:00", 14], ["06T12:15", 14], ["06T12:30", 16], ["06T12:45", 15, 16], ["06T13:00", 16], ["06T19:00", 17]])
    assert.deepEqual(await read(w, at, ...hours.map(a)), ["2027-01-06 09:15-09:45", ...hours.map(h => `2027-01-06 ${h + 1}:15-${h + 1}:45`)], at);
});
test("même identifiant : la séance terminée sort à la lecture où la suivante est déplacée, elle reste", async t => {
  for (const [day, from, to, moved] of [["20270106", 14, 16, "2027-01-06 17:15-17:45"], ["20270113", "08", 10, "2027-01-13 11:15-11:45"]]) {
    const w = world(t); await read(w, "06T07:00", course("a", "20270106"), course("a", day, from));
    assert.deepEqual(await read(w, "06T12:00", course("a", day, to)), ["2027-01-06 09:15-09:45", moved]);
  }
});
test("même identifiant pour plusieurs séances : une séance terminée corrigée ou reportée après les autres est remplacée", async t => {
  const w = world(t), a = (day, hour) => course("a", day, hour); await read(w, "06T07:00", a("20270106", "08"), a("20270106", 10), a("20270107"));
  assert.deepEqual(await read(w, "06T12:00", a("20270106", "07"), a("20270106", 11), a("20270107")), ["2027-01-06 08:15-08:45", "2027-01-06 12:15-12:45", "2027-01-07 09:15-09:45"]);
  assert.deepEqual(await read(w, "06T12:15", a("20270106", 11), a("20270107"), a("20270108")), ["2027-01-06 12:15-12:45", "2027-01-07 09:15-09:45", "2027-01-08 09:15-09:45"]);
});
test("cours terminé corrigé après coup, même identifiant : remplacé, pas dédoublé", async t => {
  const w = world(t), b = course("b", "20270107"), after = "2027-01-07 09:15-09:45"; await read(w, "06T07:00", course("a", "20270106"), b);
  assert.deepEqual(await read(w, "06T12:00", course("a", "20270106", "09"), b), ["2027-01-06 10:15-10:45", after]);
  assert.deepEqual(await read(w, "06T12:15", course("a", "20270106", "09").replace("T094500Z", "T103000Z"), b), ["2027-01-06 10:15-11:30", after]);
  assert.deepEqual(await read(w, "06T12:30", course("a", "20270106", "09").replace("Anglais", "Espagnol"), b), ["2027-01-06 10:15-10:45", after]);
  assert.deepEqual(await read(w, "06T12:45", course("a", "20270108"), b), [after, "2027-01-08 09:15-09:45"]);
});
test("installation un dimanche : la plus ancienne semaine visible dans l'app est complète, du lundi au dimanche", async t => {
  const days = ["20261206", "20261207", "20261213", "20270110"].map(d => course(d, d)), long = vevent("long", ";VALUE=DATE:20261101", ";VALUE=DATE:20261209");
  assert.deepEqual(await read(world(t), "10T12:00", ...days, long), ["2026-12-07 09:15-09:45", "2026-12-07 -", "2026-12-08 -", "2026-12-13 09:15-09:45", "2027-01-10 09:15-09:45"]);
});
