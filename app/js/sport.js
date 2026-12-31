import { addDays, daysBetween } from "./dates.js";

const toMinutes = time => { const [h, m] = time.split(":"); return h * 60 + +m; };

export const sessionsOn = (sessions, date) => sessions.filter(s => {
  const gap = daysBetween(s.date, date);
  return s.weekly ? gap >= 0 && !(s.until <= date) && gap % 7 === 0 && !s.skippedDates?.includes(date) : gap === 0;
}).sort((a, b) => a.time.localeCompare(b.time));

// Faux pour la dernière séance d'une série arrêtée.
export const repeats = (s, date) => s.weekly && !(s.until <= addDays(date, 7));

// Arrête une série à partir d'une date, sans effacer les séances déjà faites. null : plus rien à garder.
export function stopSeries(s, date) {
  const kept = s.doneDates.filter(d => d >= date && sessionsOn([s], d).length).sort(), last = kept.at(-1);
  if (!last) return s.date >= date ? null : { until: date };
  const skipped = [];
  for (let d = date; d < last; d = addDays(d, 7)) if (!kept.includes(d)) skipped.push(d);
  return { until: addDays(last, 1), skippedDates: [...new Set([...s.skippedDates, ...skipped])] };
}

export function conflicts(session, date, courses) {
  const start = toMinutes(session.time), end = start + session.minutes;
  return courses.filter(c => c.date === date && c.start && toMinutes(c.start) < end && toMinutes(c.end) > start);
}
