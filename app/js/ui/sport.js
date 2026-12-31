import { courseWeek } from "../courses.js";
import { addDays, capital, daysBetween, formatDay, weekDays } from "../dates.js";
import { conflicts, repeats, sessionsOn, stopSeries } from "../sport.js";
import { sportArt } from "./art.js";
import { card, iconButton, row } from "./cards.js";
import { button, closeDialog, closeIf, empty, cover, h, latest as find, openDialog, openForm } from "./dom.js";

const when = (date, time) => [
  { name: "date", label: "Jour", type: "date", value: date, required: true }, { name: "time", label: "Heure", type: "time", value: time, required: true }];

export function openSession(state, actions, s, date) {
  const path = "sessions/" + s.id, done = s.doneDates.includes(date), again = repeats(s, date);
  const content = state.workouts.find(w => w.id === s.workoutId)?.content;
  // Au moment d'écrire, on repart de la version la plus récente : un autre appareil a pu la modifier.
  const latest = () => find(state.sessions, s.id, "séance");
  const act = async write => { if (await actions.save(write)) closeIf(token); };
  const skip = store => store.patch(path, { skippedDates: [...new Set([...latest().skippedDates, date])] });
  const token = openDialog(cover(sportArt(s.name), s.name),
    h("p", {}, `${formatDay(date)} à ${s.time}, ${s.minutes} min${again ? ", chaque semaine" : ""}`),
    content && h("p", { className: "note pre", style: "margin-top:12px" }, content),
    h("div", { className: "actions" },
      button(done ? "Marquer non faite" : "Marquer faite", () => act(st => { const { doneDates } = latest(); return st.patch(path, { doneDates: done ? doneDates.filter(d => d !== date) : [...new Set([...doneDates, date])] }); }), { className: "primary" }),
      button("Déplacer", () => openForm("Déplacer la séance", [...when(date, s.time), ...(again ? [{ name: "all", label: "Déplacer aussi toutes les suivantes", type: "checkbox" }] : [])], v => actions.save(async st => {
        const now = latest(), wasDone = now.doneDates.includes(date) ? [v.date] : [];
        if (!s.weekly || v.all) {
          // La série garde son passé : elle s'arrête ici et une nouvelle prend la suite.
          if (!s.weekly) return st.patch(path, { date: v.date, time: v.time, doneDates: wasDone });
          const shift = daysBetween(date, v.date), before = addDays(date, -7), moved = list => list.filter(d => d >= date).map(d => addDays(d, shift));
          if (now.date < date && v.date <= before) throw new Error(`Choisis un jour après la séance précédente, ${formatDay(before)}.`);
          await st.create("sessions", { ...copy(now), date: v.date, time: v.time, skippedDates: moved(now.skippedDates), doneDates: moved(now.doneDates), ...(now.until && { until: addDays(now.until, shift) }) });
          return s.date === date ? st.remove(path) : st.patch(path, { until: date });
        }
        await st.create("sessions", { ...copy(now), date: v.date, time: v.time, weekly: false, doneDates: wasDone });
        await skip(st);
      }))),
      button(s.weekly ? "Annuler cette séance" : "Supprimer", () => act(s.weekly ? skip : st => st.remove(path)), { className: "danger" }),
      again && button("Arrêter la répétition", () => act(st => { const left = stopSeries(latest(), date); return left ? st.patch(path, left) : st.remove(path); }), { className: "danger" })));
}
const copy = ({ workoutId, name, minutes, weekly }) => ({ workoutId, name, minutes, weekly, doneDates: [], skippedDates: [] });

function editWorkout(state, actions, w) {
  openForm(w ? "Modifier la séance type" : "Nouvelle séance type", [
    { name: "name", label: "Nom", value: w?.name, required: true },
    { name: "minutes", label: "Durée en minutes", type: "number", min: 5, max: 600, value: w?.minutes ?? 60, required: true },
    { name: "content", label: "Contenu, facultatif", type: "textarea", value: w?.content },
  ], (v, changed) => actions.save(s => {
    if (!w) return s.create("workouts", v);
    find(state.workouts, w.id, "séance type");
    return s.patch("workouts/" + w.id, changed);
  }));
  if (w) document.querySelector("dialog .actions").append(button("Supprimer", async () => {
    if (await actions.save(s => s.remove("workouts/" + w.id))) closeDialog();
  }, { className: "danger" }));
}

const plan = (state, actions, w) => openForm(`Planifier « ${w.name} »`, [
  ...when(state.monday > state.today ? state.monday : state.today, "18:00"), { name: "weekly", label: "Répéter chaque semaine", type: "checkbox" },
], v => actions.save(s => s.create("sessions", { ...copy({ workoutId: w.id, name: w.name, minutes: w.minutes, weekly: v.weekly }), date: v.date, time: v.time })));

export function render(root, state, actions) {
  const courses = courseWeek(state.courseDocs, state.courseStatus, state.monday).courses;
  const planned = weekDays(state.monday).flatMap(date => sessionsOn(state.sessions, date).map(s => [date, s]));
  root.replaceChildren(
    planned.length ? row("seances", "Séances prévues", planned.map(([date, s]) => {
      const clash = conflicts(s, date, courses);
      return card({ title: s.name, tag: `${capital(formatDay(date, { weekday: "long" }))} ${s.time}`, sub: `${formatDay(date, { day: "numeric", month: "long" })} · ${s.minutes} min${repeats(s, date) ? " · chaque semaine" : ""}`, done: s.doneDates.includes(date),
        alert: clash.length > 0 && `Chevauche : ${clash.map(c => c.subject).join(", ")}`, art: () => sportArt(s.name), aria: `${s.name}, ${formatDay(date)}`, open: () => openSession(state, actions, s, date) });
    })) : h("section", {}, h("div", { className: "head" }, h("h2", {}, "Séances prévues")), empty("Aucune séance cette semaine.")),
    row("types", "Séances types", state.workouts.map(w => h("div", { className: "card" }, h("span", { className: "pic" }, sportArt(w.name)), h("span", { className: "name" }, w.name), h("span", { className: "sub" }, `${w.minutes} min`),
      h("div", { className: "actions", style: "margin-top:12px" }, button("Planifier", () => plan(state, actions, w), { className: "primary" }), button("Modifier", () => editWorkout(state, actions, w), { "aria-label": `Modifier ${w.name}` })))),
      { tools: iconButton("add", "Nouvelle séance type", () => editWorkout(state, actions)) }),
    state.workouts.length ? "" : empty("Crée une séance type avec le bouton +, puis planifie-la dans ta semaine."));
}
