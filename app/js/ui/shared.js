// Éléments communs à l'accueil et à la semaine.
import { courseWeek } from "../courses.js";
import { capital, formatDay, isWeekend } from "../dates.js";
import { SLOTS } from "../meals.js";
import { addMinutes, progress } from "../next.js";
import { partsOn } from "../planner.js";
import { conflicts, sessionsOn } from "../sport.js";
import { MEAL_MINUTES, mealSlot, mealTime } from "../timeline.js";
import { courseArt, courseColor, mealArt, sportArt, sportColor, taskArt, trayArt } from "./art.js";
import { button, cover, h, openDialog } from "./dom.js";
import { openRecipe } from "./meals.js";
import { openSession } from "./sport.js";
import { whenRead } from "./status.js";
import { addTask, openPart, taskRow } from "./tasks.js";

export const SLOT_NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
export const coursesFor = (state, monday) => courseWeek(state.courseDocs, state.courseStatus, monday);
export const sourceOf = (state, m) => state.meals.find(x => `${x.date}_${x.slot}` === m.batchOf) ?? m;

function openCourse(state, actions, c) {
  const tasks = state.tasks.filter(t => t.course === c.subject && !t.done).sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  const facts = [["Horaire", c.start ? `${c.start} – ${c.end}` : "Toute la journée"], ["Salle", c.room], ["Enseignant", c.teacher], ["Type", { CM: "Cours magistral", TD: "TD", TP: "TP" }[c.type]]].filter(([, v]) => v);
  openDialog(cover(courseArt(c.subject), c.subject), h("p", { className: "note", style: "margin-bottom:18px" }, capital(formatDay(c.date))), h("dl", { className: "facts" }, facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
    ...(tasks.length ? [h("h3", {}, "À faire pour ce cours"), h("div", {}, tasks.map(t => taskRow(state, actions, t)))] : []),
    h("div", { className: "actions" }, button("Ajouter une tâche", () => addTask(state, actions, { course: c.subject, due: c.date >= state.today ? c.date : null }))));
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
      sub: [c.room, c.teacher].filter(Boolean).join(" · "), room: c.room, color: courseColor(c.subject), art: () => courseArt(c.subject), open: () => openCourse(state, actions, c),
    })),
    ...sessionsOn(state.sessions, date).map(s => {
      const clash = conflicts(s, date, courses).map(c => c.subject).join(", ");
      return { time: s.time, end: addMinutes(s.time, s.minutes), kind: "sport", label: "Sport", title: s.name, sub: `${s.minutes} min`, done: s.doneDates.includes(date),
        aria: `${s.name}, ${formatDay(date)}`, alert: clash && `Chevauche : ${clash}`, color: sportColor(s.name), art: () => sportArt(s.name), open: () => openSession(state, actions, s, date) };
    }),
  ];
  const work = partsOn(state.tasks, date).map(w => {
    const clash = conflicts(w.part, date, courses).map(c => c.subject).join(", ");
    return { time: w.part.time, end: addMinutes(w.part.time, w.part.minutes), kind: "tache", label: "Tâche", title: w.task.title, sub: w.task.course ?? `${w.part.minutes} min`, done: w.part.done,
      alert: clash && `Chevauche : ${clash}`, color: w.task.course ? courseColor(w.task.course) : "#4a5bd0", art: taskArt, open: () => openPart(state, actions, w) };
  });
  const items = [...busy, ...work, ...state.meals.filter(m => m.date === date).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map(m => mealItem(state, actions, m, busy))];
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
  const { error, readAt } = coursesFor(state, monday), at = readAt && whenRead(readAt, state.today);
  if (error) return h("p", { className: "alert" }, error + (at ? ` Dernière lecture ${at}.` : ""));
  return h("p", { className: "note" }, `Cours lus ${at}`);
}
