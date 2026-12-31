import test from "node:test";
import assert from "node:assert/strict";
import { parseIcs } from "../server/ics.js";

const vevent = (uid, start, end, o = "") => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nDTEND${end}\r\n${o || "SUMMARY:TD - C\r\nLOCATION:Salle A101"}\r\nEND:VEVENT\r\n`;
const ics = (...e) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + e.join("") + "END:VCALENDAR\r\n";
const A = vevent("a", ":20270104T081500Z", ":20270104T104500Z"), at = ms => new Date(ms).toISOString();

test("lignes repliées, caractères échappés, date d'export ignorée", () => {
  const [e] = parseIcs(ics(vevent("a", ":20270104T081500Z", ":20270104T104500Z", "SUMMARY:TD - Program\r\n mation C\\, bases\r\nDESCRIPTION:G01\\nMARTIN Claire\\n(Exporté le:30/12/2026 17:02)\r\nLOCATION:A101")));
  assert.deepEqual([e.title, e.description, e.location], ["TD - Programmation C, bases", "G01\nMARTIN Claire", "A101"]);
});
test("heures UTC et heure de Paris, été comme hiver", () => {
  const [w, s, u] = parseIcs(ics(vevent("w", ";TZID=Europe/Paris:20270326T080000", ";TZID=Europe/Paris:20270326T090000"), vevent("s", ';TZID="Europe/Paris":20270329T080000', ";TZID=Europe/Paris:20270329T090000"), A));
  assert.deepEqual([w, s, u].map(e => at(e.start)), ["2027-03-26T07:00:00.000Z", "2027-03-29T06:00:00.000Z", "2027-01-04T08:15:00.000Z"]);
});
test("journée entière, titre absent, fin absente", () => {
  const [day, bare] = parseIcs(ics(vevent("j", ";VALUE=DATE:20270105", ";VALUE=DATE:20270106", "LOCATION:Campus"), "BEGIN:VEVENT\nUID:b\nDTSTART:20270104T081500Z\nEND:VEVENT\n"));
  assert.deepEqual([day.allDay, day.title, at(day.start)], [true, "Cours", "2027-01-04T23:00:00.000Z"]);
  assert.deepEqual([bare.allDay, at(bare.end)], [false, "2027-01-04T09:15:00.000Z"]);
});
test("durée à la place de la fin", () => {
  const minutes = d => { const [e] = parseIcs(ics(`BEGIN:VEVENT\r\nUID:d\r\nDTSTART:20270104T081500Z\r\nDURATION:${d}\r\nEND:VEVENT\r\n`)); return (e.end - e.start) / 6e4; };
  assert.deepEqual(["PT3H", "PT1H30M", "PT45M", "+PT90M", "P1DT2H", "P1W", "PT5400S"].map(minutes), [180, 90, 45, 90, 1560, 10080, 90]);
  for (const bad of ["secret", "P", "PT", "-PT1H"]) assert.throws(() => minutes(bad), { message: "Calendrier illisible : durée inconnue." });
});
test("journées entières : fin juste, même au changement d'heure", () => {
  const days = (start, more) => { const [e] = parseIcs(ics(`BEGIN:VEVENT\r\nUID:j\r\nDTSTART;VALUE=DATE:${start}\r\n${more}END:VEVENT\r\n`)); return at(e.end); };
  assert.deepEqual([days("20271031", ""), days("20270327", "DURATION:P3D\r\n"), days("20270105", "DTEND;VALUE=DATE:20270109\r\n")], ["2027-10-31T23:00:00.000Z", "2027-03-29T22:00:00.000Z", "2027-01-08T23:00:00.000Z"]);
});
test("fins de ligne Windows, Unix, simple retour chariot ou retour chariot doublé : même lecture", () => {
  const text = ics(vevent("a", ":20270104T081500Z", ":20270104T104500Z", "SUMMARY:TD - Program\r\n mation C\r\nDESCRIPTION:G01\\nMARTIN Claire\r\nLOCATION:A101"), A), expected = parseIcs(text);
  assert.deepEqual(expected.map(e => [e.uid, e.title, e.location]), [["a", "TD - Programmation C", "A101"], ["a#2", "TD - C", "Salle A101"]]);
  for (const end of ["\n", "\r", "\r\r\n"]) assert.deepEqual(parseIcs(text.replaceAll("\r\n", end)), expected);
});
test("date impossible refusée, au début comme à la fin ; 29 février et minuit écrit 24 h acceptés", () => {
  const read = (start, end = start) => parseIcs(ics(vevent("a", start, end)))[0];
  for (const bad of ["20271301", "20270001", "20270231", "20270229", "20270431", "20270100", "20270104T250000Z", "20270104T240100Z", "20270104T086000", "20270231T080000"])
    for (const pair of [[":" + bad], [":20270104T070000Z", ":" + bad]]) assert.throws(() => read(...pair), { message: "Calendrier illisible : date inconnue." }, bad);
  assert.deepEqual([at(read(";VALUE=DATE:20280229").start), at(read(":20270104T220000Z", ":20270104T240000Z").end)], ["2028-02-28T23:00:00.000Z", "2027-01-05T00:00:00.000Z"]);
});
test("identifiant répété : deux cours distincts", () => assert.deepEqual(parseIcs(ics(A, A)).map(e => e.uid), ["a", "a#2"]));
test("rappel imbriqué ignoré, cours annulé retiré", () => {
  const alarm = "SUMMARY:CM - Réseaux\r\nDESCRIPTION:Vraie\r\nBEGIN:VALARM\r\nDESCRIPTION:Rappel\r\nRRULE:FREQ=DAILY\r\nEND:VALARM\r\nLOCATION:B1";
  const list = parseIcs(ics(vevent("a", ":20270104T081500Z", ":20270104T104500Z", alarm), vevent("x", ":20270104T081500Z", ":20270104T104500Z", "SUMMARY:Annulé\r\nSTATUS:CANCELLED")));
  assert.deepEqual(list.map(e => [e.uid, e.description, e.location]), [["a", "Vraie", "B1"]]);
});
test("cours répétés refusés, règles de fuseau acceptées", () => {
  for (const rule of ["RRULE:FREQ=WEEKLY", "RDATE;VALUE=DATE:20270111"]) assert.throws(() => parseIcs(ics(vevent("a", ":20270104T081500Z", ":20270104T104500Z", "SUMMARY:X\r\n" + rule))), { message: "Calendrier illisible : cours répétés non pris en charge." });
  const zone = "BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nBEGIN:DAYLIGHT\r\nDTSTART:19810329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n";
  assert.equal(parseIcs(ics(zone, A)).length, 1);
});
test("contenu invalide refusé, sans recopier le contenu reçu", () => {
  for (const bad of ["", "<html>secret</html>", "BEGIN:VCALENDAR\r\n" + A, ics(vevent("a", ":secret", ":x")), ics("BEGIN:VEVENT\r\nSUMMARY:secret\r\nEND:VEVENT\r\n")])
    assert.throws(() => parseIcs(bad), e => /calendrier/i.test(e.message) && !e.message.includes("secret"));
});
test("autre fuseau converti, fuseau inconnu lu à l'heure de Paris", () => {
  const start = (zone, time = "20270105T090000") => at(parseIcs(ics(vevent("z", `;TZID=${zone}:${time}`, `;TZID=${zone}:${time}`)))[0].start);
  assert.deepEqual(["Europe/London", '"America/New_York"', "UTC", "/exemple.org/Europe/London", "Asia/Kolkata"].map(z => start(z)), ["09:00", "14:00", "09:00", "09:00", "03:30"].map(h => `2027-01-05T${h}:00.000Z`));
  assert.deepEqual(["Europe/Paris", "Romance Standard Time", "Perso"].map(z => start(z)), Array(3).fill("2027-01-05T08:00:00.000Z"));
  assert.deepEqual([start("Europe/London", "20270329T090000"), start("America/New_York", "20270314T090000"), start("America/New_York", "20270313T090000")], ["2027-03-29T08:00:00.000Z", "2027-03-14T13:00:00.000Z", "2027-03-13T14:00:00.000Z"]);
});
