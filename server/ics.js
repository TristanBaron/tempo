// Lecture d'un calendrier iCal. Au moindre doute, une erreur : mieux vaut garder les anciens cours qu'en perdre.
import { addDays, isDate, parisParts } from "../app/js/dates.js";

const MINUTE = 6e4, HOUR = 60 * MINUTE;
const PROPERTY = /^([A-Z][A-Z0-9-]*)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/;

export function parseIcs(text) {
  const body = text.trim();
  if (!body.startsWith("BEGIN:VCALENDAR") || !body.endsWith("END:VCALENDAR")) throw new Error("Le lien n'a pas renvoyé un calendrier complet.");
  const events = [];
  let current = null, nested = null; // nested : bloc contenu dans un cours, comme un rappel
  for (const line of body.replace(/\r+\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    if (nested) { if (line === "END:" + nested) nested = null; }
    else if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT" && current) { if (current.STATUS !== "CANCELLED") events.push(toEvent(current)); current = null; }
    else if (current && line.startsWith("BEGIN:")) nested = line.slice(6);
    else if (current) {
      const m = line.match(PROPERTY);
      if (m) { current[m[1]] = m[3]; current[m[1] + " zone"] = zoneOf(m[2]); }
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
  const start = parseTime(raw.DTSTART, raw["DTSTART zone"]), allDay = !raw.DTSTART.includes("T");
  const end = raw.DTEND ? parseTime(raw.DTEND, raw["DTEND zone"]) : after(start, raw.DURATION ? parseDuration(raw.DURATION) : { days: allDay ? 1 : 0, ms: allDay ? 0 : HOUR });
  return {
    uid: raw.UID, start, end, allDay,
    title: text("SUMMARY") || "Cours", location: text("LOCATION"),
    // La date d'export change à chaque lecture.
    description: text("DESCRIPTION").replace(/\(Export[^)]*\)/gi, "").trim(),
  };
}

function parseDuration(value) {
  const m = value.match(/^\+?P(?=.)(?:(\d+)W)?(?:(\d+)D)?(?:T(?=.)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) throw new Error("Calendrier illisible : durée inconnue.");
  const [w, d, h, min, s] = m.slice(1).map(x => Number(x ?? 0));
  return { days: w * 7 + d, ms: h * HOUR + min * MINUTE + s * 1000 };
}
// Un jour garde la même heure de Paris, même s'il dure 23 ou 25 heures.
function after(start, { days, ms }) {
  if (!days) return start + ms;
  const { date, time } = parisParts(new Date(start));
  return parseTime(`${addDays(date, days)}T${time}00`.replace(/[-:]/g, "")) + ms;
}

// Fuseau écrit dans la ligne, ou undefined pour Paris et pour les noms que Node ne connaît pas.
const zones = new Map();
function zoneOf(params) {
  const name = params.match(/;TZID="?([^";]+)/)?.[1].match(/([A-Za-z_]+\/)?[\w+-]+$/)?.[0];
  if (!name || name === "Europe/Paris") return undefined;
  if (!zones.has(name)) {
    let format;
    try { format = new Intl.DateTimeFormat("en-GB", { timeZone: name, dateStyle: "short", timeStyle: "medium" }); } catch { /* lu à l'heure de Paris */ }
    zones.set(name, format);
  }
  return zones.get(name);
}
function offset(format, at) {
  const [d, mo, y, h, mi, s] = format.format(at).match(/\d+/g).map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s) - at;
}

// Sans Z final ni autre fuseau, l'heure est celle de Paris. 24 h 00 est minuit, à la fin du jour.
function parseTime(value, zone) {
  const m = value.match(/^(\d{4})(\d\d)(\d\d)(?:T([01]\d|2[0-3]|24(?=0000))([0-5]\d)\d\d(Z?))?$/);
  if (!m || !isDate(m.slice(1, 4).join("-"))) throw new Error("Calendrier illisible : date inconnue.");
  const [y, mo, d, h, mi] = m.slice(1, 6).map(x => Number(x ?? 0)), asUtc = Date.UTC(y, mo - 1, d, h, mi);
  if (m[6]) return asUtc;
  if (zone && m[4]) return asUtc - offset(zone, asUtc - offset(zone, asUtc));
  // Paris a une ou deux heures d'avance : on garde celle qui redonne l'heure écrite.
  const summer = asUtc - 2 * HOUR, { date, time } = parisParts(new Date(summer));
  return `${date}T${time}` === new Date(asUtc).toISOString().slice(0, 16) ? summer : asUtc - HOUR;
}
