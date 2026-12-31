import { parisParts } from "./dates.js";

const TEACHER = /^\p{Lu}[\p{Lu}' -]+ \p{Lu}\p{Ll}[\p{L}' -]*$/u;

function moment(value = {}) {
  if (value.date) return { date: value.date, time: "" };
  // Sans décalage horaire, l'heure est déjà celle de Paris.
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(value.dateTime ?? "")) {
    const [date = "", time = ""] = (value.dateTime ?? "").split("T");
    return { date, time: time.slice(0, 5) };
  }
  return parisParts(new Date(value.dateTime));
}

// Cours d'une semaine, d'après les documents écrits par le serveur.
export function courseWeek(docs, status, monday) {
  const courses = docs.find(d => d.id === monday)?.courses ?? [];
  return {
    courses: courses.toSorted((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
    readAt: status?.readAt ? new Date(status.readAt) : null,
    error: status?.error ?? (status?.readAt ? null : "Les cours ne sont pas encore arrivés sur le serveur."),
  };
}

// Groupe en fin de titre, parfois précédé de la classe et du semestre : « GI2 S3 G3 bis ».
const GROUP = /[\s-]+(?:[A-Z]{2,4}\d\s+(?:S\d+\s+)?)?(?:G\d+(?:\/\d+)?|GP\d+)(?:\s+bis)?$/;
// Espace perdue par l'emploi du temps : « sécuritéau travail ».
const GLUED = /(\p{Ll}té)(aux?|du|des?|et|en)(?=\s)/gu;

export function parseCourse(event) {
  const title = event.summary?.trim() || "Cours";
  const match = title.match(/^(CM|TD|TP)\s*-\s*(.+)$/);
  const subject = (match ? match[2].replace(/^[A-Z]{2,4}\d\s+[A-Z]{3,5}\s+/, "").replace(/^UE\d+\s+/, "") : title).replace(GROUP, "").replace(GLUED, "$1 $2");
  const lines = (event.description ?? "").replace(/<[^>]*>/g, "\n").split("\n").map(l => l.trim());
  const start = moment(event.start);
  return {
    id: event.id, date: start.date, start: start.time, end: moment(event.end).time,
    type: match?.[1] ?? "Autre", subject,
    room: (event.location ?? "").replace(/^Salle\s+/, ""),
    teacher: lines.filter(l => TEACHER.test(l)).join(", "),
  };
}
