import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../google/Code.gs", import.meta.url), "utf8");
const NOW = Date.parse("2027-01-04T06:00:00Z");
const plain = x => JSON.parse(JSON.stringify(x));

// Faux agenda Google : assez fidèle pour observer ce que sync() y laisse.
function world(feed) {
  const w = { feed, code: 200, events: [], writes: 0, props: { }, deleted: 0 };
  const make = (title, start, end, o = {}) => {
    const tags = {}; w.writes++;
    const e = { title, start, end, location: o.location ?? "", description: o.description ?? "",
      setTag: (k, v) => { if (w.failTag) throw new Error("quota"); tags[k] = v; }, getTag: k => tags[k] ?? null, isAllDayEvent: () => !!o.allDay, getAllDayStartDate: () => e.start, getAllDayEndDate: () => e.end,
      getTitle: () => e.title, getStartTime: () => e.start, getEndTime: () => e.end, getLocation: () => e.location, getDescription: () => e.description,
      setTitle: v => { e.title = v; w.writes++; }, setTime: (a, b) => { e.start = a; e.end = b; w.writes++; },
      setAllDayDates: (a, b) => { e.start = a; e.end = b; w.writes++; },
      setLocation: v => { e.location = v; w.writes++; }, setDescription: v => { e.description = v; w.writes++; },
      deleteEvent: () => { w.events = w.events.filter(x => x !== e); w.deleted++; } };
    w.events.push(e); return e;
  };
  w.make = make;
  const cal = { getId: () => "cal", createEvent: make, setTimeZone() {},
    createAllDayEvent: (t, a, b, o) => make(t, a, b, { ...o, allDay: true }),
    getEvents: (a, b) => w.events.filter(e => e.start < b && e.end > a) };
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return w.now ?? NOW; } }
  w.ctx = vm.createContext({ Date: FakeDate, Logger: { log() {} },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => w.code, getContentText: () => w.feed }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] ?? null, setProperty: (k, v) => (w.props[k] = v), deleteProperty: k => delete w.props[k] }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !w.locked, releaseLock() {} }) },
    CalendarApp: { getCalendarById: id => (id === "cal" ? cal : null), createCalendar: () => cal },
    Utilities: { computeDigest: (_, s) => s, base64Encode: s => s, DigestAlgorithm: { MD5: 1 }, Charset: { UTF_8: 1 } },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => (w.every = n) }) }) }) } });
  vm.runInContext(source.replace('"COLLE_TON_LIEN_ICI"', '"https://exemple.fr/cal"'), w.ctx);
  w.props.CALENDAR_ID = "cal";
  return w;
}
const vevent = (uid, start, end, o = "") => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nDTEND${end}\r\n${o || "SUMMARY:TD - C\r\nLOCATION:Salle A101"}\r\nEND:VEVENT\r\n`;
const ics = (...e) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + e.join("") + "END:VCALENDAR\r\n";
const A = vevent("a", ":20270104T081500Z", ":20270104T104500Z"), B = vevent("b", ":20270105T081500Z", ":20270105T104500Z");
const parse = text => plain(world("").ctx.parseIcs(text));

test("lignes repliées et caractères échappés", () => {
  const [e] = parse(ics(vevent("a", ":20270104T081500Z", ":20270104T104500Z", "SUMMARY:TD - Program\r\n mation C\\, bases\r\nDESCRIPTION:G01\\nMARTIN Claire\\n(Exporté le:30/12/2026 17:02)\r\nLOCATION:A101")));
  assert.equal(e.title, "TD - Programmation C, bases");
  assert.equal(e.description, "G01\nMARTIN Claire");
});
test("heures UTC et TZID, été comme hiver", () => {
  const [w, s, u] = parse(ics(
    vevent("w", ";TZID=Europe/Paris:20270326T080000", ";TZID=Europe/Paris:20270326T090000"),
    vevent("s", ";TZID=Europe/Paris:20270329T080000", ";TZID=Europe/Paris:20270329T090000"), A));
  assert.equal(new Date(w.start).toISOString(), "2027-03-26T07:00:00.000Z");
  assert.equal(new Date(s.start).toISOString(), "2027-03-29T06:00:00.000Z");
  assert.equal(new Date(u.start).toISOString(), "2027-01-04T08:15:00.000Z");
});
test("contenu invalide refusé", () => {
  for (const bad of ["", "<html>Erreur</html>", "BEGIN:VCALENDAR\r\n" + A]) assert.throws(() => parse(bad), /calendrier/i);
});
test("ajoute, ne refait rien, met à jour la salle, supprime", () => {
  const w = world(ics(A, B)); w.ctx.sync();
  assert.equal(w.events.length, 2);
  const n = w.writes; w.ctx.sync(); w.props.LAST_FEED = ""; w.ctx.sync();
  assert.equal(w.writes, n);
  w.feed = ics(A.replace("A101", "B204"), B); w.ctx.sync();
  assert.deepEqual([w.events.length, w.events[0].location], [2, "Salle B204"]);
  w.feed = ics(B); w.ctx.sync();
  assert.deepEqual([w.events.length, w.deleted], [1, 1]);
});
test("cours déplacé hors de la période déjà lue", () => {
  const w = world(ics(A, B)); w.ctx.sync();
  w.feed = ics(A, vevent("b", ":20270510T081500Z", ":20270510T104500Z")); w.ctx.sync();
  assert.equal(w.events.length, 2);
});
test("aucune suppression si le calendrier est vide, en erreur ou coupé", () => {
  const w = world(ics(A, B)); w.ctx.sync();
  for (const [code, feed] of [[200, ics()], [200, "<html>"], [500, ics(A)]]) {
    Object.assign(w, { code, feed }); assert.throws(() => w.ctx.sync()); assert.equal(w.events.length, 2);
  }
});
test("ne touche ni aux événements personnels ni au passé", () => {
  const w = world(ics(A)); w.make("Dentiste", new Date(NOW + 36e5), new Date(NOW + 72e5));
  const old = w.make("Vieux cours", new Date("2026-12-01T08:00:00Z"), new Date("2026-12-01T09:00:00Z")); old.setTag("ICS_UID", "old");
  w.ctx.sync(); assert.equal(w.deleted, 0); assert.equal(w.events.length, 3);
});
test("reprend au passage suivant si le temps manque", () => {
  const w = world(ics(A, B)); let t = NOW;
  Object.defineProperty(w, "now", { configurable: true, get: () => (t += 3 * 60e3) }); w.ctx.sync();
  assert.ok(w.events.length < 2);
  Object.defineProperty(w, "now", { configurable: true, get: () => NOW }); w.ctx.sync();
  assert.equal(w.events.length, 2);
});
test("deux exécutions simultanées : la seconde s'arrête", () => {
  const w = world(ics(A)); w.locked = true; w.ctx.sync(); assert.equal(w.events.length, 0);
});
test("install programme un passage toutes les 15 minutes", () => {
  const w = world(ics(A)); w.ctx.install(); assert.deepEqual([w.every, w.events.length], [15, 1]);
});

test("étiquette impossible : pas de doublon au passage suivant", () => {
  const w = world(ics(A)); w.failTag = true; assert.throws(() => w.ctx.sync()); assert.equal(w.events.length, 0);
  w.failTag = false; w.ctx.sync(); assert.equal(w.events.length, 1);
});
test("cours très lointain : pas ajouté à chaque passage", () => {
  const w = world(ics(A, vevent("far", ":20290105T081500Z", ":20290105T104500Z"))); w.ctx.sync(); w.props.LAST_FEED = ""; w.ctx.sync(); assert.equal(w.events.length, 1);
});
test("journée entière : bon jour, aucune réécriture", () => {
  const w = world(ics(vevent("j", ";VALUE=DATE:20270105", ";VALUE=DATE:20270106"))); w.ctx.sync();
  assert.equal(w.events[0].start.getDate(), 5); const n = w.writes; w.props.LAST_FEED = ""; w.ctx.sync(); assert.equal(w.writes, n);
});
