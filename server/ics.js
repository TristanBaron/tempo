// Lecture d'un calendrier iCal. Au moindre doute, une erreur : mieux vaut garder les anciens cours qu'en perdre.
import { parisParts } from "../app/js/dates.js";

const HOUR = 36e5, DAY = 864e5;
const PROPERTY = /^([A-Z][A-Z0-9-]*)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/;

export function parseIcs(text) {
  const body = text.trim();
  if (!body.startsWith("BEGIN:VCALENDAR") || !body.endsWith("END:VCALENDAR")) throw new Error("Le lien n'a pas renvoyé un calendrier complet.");
  const events = [];
  let current = null, nested = null; // nested : bloc contenu dans un cours, comme un rappel
  for (const line of body.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (nested) { if (line === "END:" + nested) nested = null; }
    else if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT" && current) { if (current.STATUS !== "CANCELLED") events.push(toEvent(current)); current = null; }
    else if (current && line.startsWith("BEGIN:")) nested = line.slice(6);
    else if (current) {
      const m = line.match(PROPERTY);
      if (m) current[m[1]] = m[3];
    }
  }
  // Un même identifiant peut revenir pour plusieurs séances.
  const seen = new Map();
  for (const e of events) {
    const n = (seen.get(e.uid) ?? 0) + 1;
    seen.set(e.uid, n);
    if (n > 1) e.uid += "#" + n;
  }
  return events;
}

function toEvent(raw) {
  if (raw.RRULE || raw.RDATE) throw new Error("Calendrier illisible : cours répétés non pris en charge.");
  if (!raw.UID || !raw.DTSTART) throw new Error("Calendrier illisible : cours sans identifiant ou sans date.");
  const text = key => (raw[key] ?? "").replace(/\\([nN,;\\])/g, (_, c) => (c.toLowerCase() === "n" ? "\n" : c)).trim();
  const start = parseTime(raw.DTSTART), allDay = !raw.DTSTART.includes("T");
  return {
    uid: raw.UID, start, end: raw.DTEND ? parseTime(raw.DTEND) : start + (allDay ? DAY : HOUR), allDay,
    title: text("SUMMARY") || "Cours", location: text("LOCATION"),
    // La date d'export change à chaque lecture.
    description: text("DESCRIPTION").replace(/\(Export[^)]*\)/gi, "").trim(),
  };
}

// Sans Z final, l'heure est celle de Paris.
function parseTime(value) {
  const m = value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z?))?$/);
  if (!m) throw new Error("Calendrier illisible : date inconnue.");
  const [y, mo, d, h, mi] = m.slice(1, 6).map(x => Number(x ?? 0)), asUtc = Date.UTC(y, mo - 1, d, h, mi);
  if (m[6]) return asUtc;
  // Paris a une ou deux heures d'avance : on garde celle qui redonne l'heure écrite.
  const summer = asUtc - 2 * HOUR, { date, time } = parisParts(new Date(summer));
  return `${date}T${time}` === new Date(asUtc).toISOString().slice(0, 16) ? summer : asUtc - HOUR;
}
