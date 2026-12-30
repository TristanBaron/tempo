// Éléments communs aux écrans Aujourd'hui et Semaine.
import { formatDay, isWeekend } from "../dates.js";
import { conflicts, sessionsOn } from "../sport.js";
import { SLOTS } from "../meals.js";
import { button, h } from "./dom.js";
import { openRecipe } from "./meals.js";
import { openSession } from "./sport.js";

export const SLOT_NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
const mealTime = (slot, date) => ({ matin: isWeekend(date) ? "09:30" : "07:30", midi: "12:30", collation: "16:30", soir: "19:30" })[slot];
export const coursesFor = (state, monday) => state.courses[monday] ?? { courses: [], readAt: null, error: null, loading: true };

export function dayItems(state, actions, date, monday) {
  const { courses } = coursesFor(state, monday);
  const items = [
    ...courses.filter(c => c.date === date).map(c => ({
      time: c.start, end: c.end, kind: "cours", label: c.type === "Autre" ? "Cours" : c.type,
      title: c.subject, detail: [c.room, c.teacher].filter(Boolean).join(" · "),
    })),
    ...sessionsOn(state.sessions, date).map(s => ({
      time: s.time, kind: "sport", label: s.doneDates.includes(date) ? "Sport, fait" : "Sport", title: s.name, detail: `${s.minutes} min`,
      aria: `${s.name}, ${formatDay(date)}`, open: () => openSession(state, actions, s, date),
      alert: conflicts(s, date, courses).map(c => c.subject).join(", "),
    })),
    ...state.meals.filter(m => m.date === date).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map(m => ({
      time: mealTime(m.slot, date), kind: "repas", label: SLOT_NAMES[m.slot], title: m.title, detail: `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal`,
      open: () => openRecipe(state, actions, m),
    })),
  ];
  if (!isWeekend(date) && state.meals.some(m => m.date === date)) items.push({ time: "12:30", kind: "repas", label: "Midi", title: "CROUS", detail: "" });
  return items.sort((a, b) => a.time.localeCompare(b.time));
}

export const itemBody = i => [
  h("span", { className: "kind" }, i.label),
  h("div", {}, i.open ? button(i.title, i.open, { className: "link", "aria-label": i.aria }) : h("span", { className: "name" }, i.title)),
  i.detail && h("p", {}, i.detail),
  i.alert && h("p", { className: "alert" }, `Chevauche : ${i.alert}`),
];

export function coursesNotice(state, monday) {
  const { error, readAt, loading } = coursesFor(state, monday);
  const at = readAt && new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(readAt);
  if (error) return h("p", { className: "alert" }, error + (at ? ` Dernière lecture à ${at}.` : ""));
  return h("p", { className: "note" }, loading ? "Lecture des cours…" : `Cours lus à ${at}`);
}
