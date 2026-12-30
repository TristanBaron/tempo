// Éléments communs à l'accueil et à la semaine.
import { formatDay, isWeekend } from "../dates.js";
import { SLOTS } from "../meals.js";
import { addMinutes, progress } from "../next.js";
import { conflicts, sessionsOn } from "../sport.js";
import { courseArt, mealArt, sportArt, trayArt } from "./art.js";
import { h } from "./dom.js";
import { openRecipe } from "./meals.js";
import { openSession } from "./sport.js";

export const SLOT_NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
const mealTime = (slot, date) => ({ matin: isWeekend(date) ? "09:30" : "07:30", midi: "12:30", collation: "16:30", soir: "19:30" })[slot];
export const coursesFor = (state, monday) => state.courses[monday] ?? { courses: [], readAt: null, error: null, loading: true };
export const sourceOf = (state, m) => state.meals.find(x => `${x.date}_${x.slot}` === m.batchOf) ?? m;

export function mealItem(state, actions, m) {
  const time = mealTime(m.slot, m.date);
  return { time, end: addMinutes(time, 45), kind: "repas", label: SLOT_NAMES[m.slot], title: m.title, sub: `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal`,
    art: () => mealArt(m, sourceOf(state, m)), open: () => openRecipe(state, actions, m) };
}
export function dayItems(state, actions, date, monday) {
  const { courses } = coursesFor(state, monday);
  const items = [
    ...courses.filter(c => c.date === date).map(c => ({
      time: c.start, end: c.end, kind: "cours", label: c.type === "Autre" ? "Cours" : c.type, title: c.subject,
      sub: [c.room, c.teacher].filter(Boolean).join(" · "), art: () => courseArt(c.subject),
    })),
    ...sessionsOn(state.sessions, date).map(s => {
      const clash = conflicts(s, date, courses).map(c => c.subject).join(", ");
      return { time: s.time, end: addMinutes(s.time, s.minutes), kind: "sport", label: "Sport", title: s.name, sub: `${s.minutes} min`, done: s.doneDates.includes(date),
        aria: `${s.name}, ${formatDay(date)}`, alert: clash && `Chevauche : ${clash}`, art: () => sportArt(s.name), open: () => openSession(state, actions, s, date) };
    }),
    ...state.meals.filter(m => m.date === date).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map(m => mealItem(state, actions, m)),
  ];
  if (!isWeekend(date) && state.meals.some(m => m.date === date)) items.push({ time: "12:30", end: "13:15", kind: "repas", label: "Midi", title: "CROUS", sub: "Rien à cuisiner", art: trayArt });
  return items.sort((a, b) => a.time.localeCompare(b.time));
}
// now : heure actuelle si la carte concerne aujourd'hui.
export const toCard = (item, now) => {
  const past = !!now && !!item.end && item.end <= now;
  return { ...item, tag: item.kind === "cours" ? `${item.label} ${item.time ? `${item.time} – ${item.end}` : "Journée"}` : `${item.label} ${item.time}`, past, done: item.done || (past && item.kind === "cours"), progress: now ? progress(item, now) : 0 };
};

export function coursesNotice(state, monday) {
  const { error, readAt, loading } = coursesFor(state, monday);
  const at = readAt && new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(readAt);
  if (error) return h("p", { className: "alert" }, error + (at ? ` Dernière lecture à ${at}.` : ""));
  return h("p", { className: "note" }, loading ? "Lecture des cours…" : `Cours lus à ${at}`);
}
