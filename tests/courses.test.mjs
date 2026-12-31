import test from "node:test";
import assert from "node:assert/strict";
import { parseCourse } from "../app/js/courses.js";

const ev = (o = {}) => ({ id: "e1", summary: "TD - GI2 INFO Programmation C et Système G01/2", location: "Salle A101 BAT.A",
  description: "GI2 INFO G01/2\nMARTIN Claire", start: { dateTime: "2027-01-04T08:15:00Z" }, end: { dateTime: "2027-01-04T10:45:00Z" }, ...o });

test("cours complet", () => {
  assert.deepEqual(parseCourse(ev()), { id: "e1", date: "2027-01-04", start: "09:15", end: "11:45", type: "TD",
    subject: "Programmation C et Système", room: "A101 BAT.A", teacher: "MARTIN Claire" });
});
for (const [title, type, subject] of [
  ["CM - GI2 INFO UE3 POO & Algorithmes & Structure données 1", "CM", "POO & Algorithmes & Structure données 1"],
  ["TD - GI2 INFO UE3 POO & Algorithmes & Structure données 1 G01", "TD", "POO & Algorithmes & Structure données 1"],
  ["TD - GI2 INFO Anglais GP1 bis", "TD", "Anglais"],
  ["TD - GI2 INFO Projet S5 - G01/2", "TD", "Projet S5"],
  ["TD - GI2 INFO Projet S5 G3", "TD", "Projet S5"],
  ["TD - GI2 INFO Santé et sécuritéau travail GI2 S3 G3 bis", "TD", "Santé et sécurité au travail"],
  ["Santé et sécuritéau travail GI2 S3 G3 bis", "Autre", "Santé et sécurité au travail"],
  ["Forum des entreprises", "Autre", "Forum des entreprises"],
]) test("titre : " + title, () => {
  const c = parseCourse(ev({ summary: title }));
  assert.deepEqual([c.type, c.subject], [type, subject]);
});
test("heure de Paris conservée au changement d'heure", () => {
  assert.equal(parseCourse(ev({ start: { dateTime: "2027-03-26T07:00:00Z" } })).start, "08:00");
  assert.equal(parseCourse(ev({ start: { dateTime: "2027-03-29T06:00:00Z" } })).start, "08:00");
});
test("description HTML et enseignant inconnu", () => {
  assert.equal(parseCourse(ev({ description: "GI2<br>DUBOIS Anne Marie<br>Enseignant(e) non communiqué(e) Campus Nord" })).teacher, "DUBOIS Anne Marie");
  assert.equal(parseCourse(ev({ description: undefined, location: undefined })).teacher, "");
});
test("événement sur la journée ou sans titre", () => {
  const c = parseCourse(ev({ summary: undefined, start: { date: "2027-01-04" }, end: { date: "2027-01-05" } }));
  assert.deepEqual([c.date, c.start, c.end, c.subject], ["2027-01-04", "", "", "Cours"]);
});
