import { daysBetween } from "./dates.js";

const toMinutes = time => { const [h, m] = time.split(":"); return h * 60 + +m; };

export const sessionsOn = (sessions, date) => sessions.filter(s => {
  const gap = daysBetween(s.date, date);
  return s.weekly ? gap >= 0 && !(s.until <= date) && gap % 7 === 0 && !s.skippedDates?.includes(date) : gap === 0;
}).sort((a, b) => a.time.localeCompare(b.time));

export function conflicts(session, date, courses) {
  const start = toMinutes(session.time), end = start + session.minutes;
  return courses.filter(c => c.date === date && c.start && toMinutes(c.start) < end && toMinutes(c.end) > start);
}
