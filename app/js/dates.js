// Les dates de l'app sont des chaînes "AAAA-MM-JJ", toujours à l'heure de Paris.
const TZ = "Europe/Paris";
const utc = date => new Date(date + "T12:00:00Z");
const iso = d => d.toISOString().slice(0, 10);

export function isDate(date) {
  const d = /^\d{4}-\d\d-\d\d$/.test(date) ? utc(date) : NaN;
  return !isNaN(d) && iso(d) === date;
}
export function addDays(date, n) {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
export const mondayOf = date => addDays(date, -((utc(date).getUTCDay() + 6) % 7));
export const weekDays = monday => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const isWeekend = date => [0, 6].includes(utc(date).getUTCDay());

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function parisParts(instant) {
  const p = Object.fromEntries(parts.formatToParts(instant).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const todayParis = (now = new Date()) => parisParts(now).date;

// Une date abîmée ne doit pas empêcher l'écran de s'afficher.
export const formatDay = (date, options = { weekday: "long", day: "numeric", month: "long" }) => !isDate(date) ? "date illisible" :
  new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(utc(date));
export const capital = text => text[0].toUpperCase() + text.slice(1);
