// Éléments communs à l'accueil et à la semaine.
import { capital, formatDay, isWeekend } from "../dates.js";
import { SLOTS } from "../meals.js";
import { addMinutes, progress } from "../next.js";
import { conflicts, sessionsOn } from "../sport.js";
import { MEAL_MINUTES, mealSlot } from "../timeline.js";
import { courseArt, courseColor, mealArt, sportArt, sportColor, trayArt } from "./art.js";
import { cover, h, openDialog } from "./dom.js";
import { openRecipe } from "./meals.js";
import { openSession } from "./sport.js";

export const SLOT_NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
const mealTime = (slot, date) => ({ matin: isWeekend(date) ? "09:30" : "07:30", midi: "12:30", collation: "16:30", soir: "19:30" })[slot];
export const coursesFor = (state, monday) => state.courses[monday] ?? { courses: [], readAt: null, error: null, loading: true };
export const sourceOf = (state, m) => state.meals.find(x => `${x.date}_${x.slot}` === m.batchOf) ?? m;

function openCourse(c) {
  const facts = [["Horaire", c.start ? `${c.start} – ${c.end}` : "Toute la journée"], ["Salle", c.room], ["Enseignant", c.teacher], ["Type", { CM: "Cours magistral", TD: "TD", TP: "TP" }[c.type]]].filter(([, v]) => v);
  openDialog(cover(courseArt(c.subject), c.subject), h("p", { className: "note", style: "margin-bottom:18px" }, capital(formatDay(c.date))), h("dl", { className: "facts" }, facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))));
}
// busy : cours et sport du jour, pour glisser le repas dans un moment libre.
export function mealItem(state, actions, m, busy = []) {
  const time = mealSlot(m.slot, mealTime(m.slot, m.date), busy);
  return { time, end: addMinutes(time, MEAL_MINUTES[m.slot]), color: "#8a8a8a", kind: "repas", label: SLOT_NAMES[m.slot], title: m.title, sub: `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal`,
    art: () => mealArt(m, sourceOf(state, m)), open: () => openRecipe(state, actions, m) };
}
export function dayItems(state, actions, date, monday) {
  const { courses } = coursesFor(state, monday);
  const busy = [
    ...courses.filter(c => c.date === date).map(c => ({
      time: c.start, end: c.end, kind: "cours", label: c.type === "Autre" ? "Cours" : c.type, title: c.subject,
      sub: [c.room, c.teacher].filter(Boolean).join(" · "), room: c.room, color: courseColor(c.subject), art: () => courseArt(c.subject), open: () => openCourse(c),
    })),
    ...sessionsOn(state.sessions, date).map(s => {
      const clash = conflicts(s, date, courses).map(c => c.subject).join(", ");
      return { time: s.time, end: addMinutes(s.time, s.minutes), kind: "sport", label: "Sport", title: s.name, sub: `${s.minutes} min`, done: s.doneDates.includes(date),
        aria: `${s.name}, ${formatDay(date)}`, alert: clash && `Chevauche : ${clash}`, color: sportColor(s.name), art: () => sportArt(s.name), open: () => openSession(state, actions, s, date) };
    }),
  ];
  const items = [...busy, ...state.meals.filter(m => m.date === date).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map(m => mealItem(state, actions, m, busy))];
  if (!isWeekend(date) && state.meals.some(m => m.date === date)) {
    const time = mealSlot("midi", "12:30", busy);
    items.push({ time, end: addMinutes(time, MEAL_MINUTES.midi), color: "#8a8a8a", kind: "repas", label: "Midi", title: "CROUS", sub: "Rien à cuisiner", art: trayArt });
  }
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
