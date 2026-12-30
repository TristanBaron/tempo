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
