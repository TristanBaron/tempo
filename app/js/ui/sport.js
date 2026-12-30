import { addDays, daysBetween, formatDay, weekDays } from "../dates.js";
import { conflicts, sessionsOn } from "../sport.js";
import { button, closeDialog, closeIf, empty, h, openDialog, openForm } from "./dom.js";

const when = (date, time) => [
  { name: "date", label: "Jour", type: "date", value: date, required: true }, { name: "time", label: "Heure", type: "time", value: time, required: true }];

export function openSession(state, actions, s, date) {
  const path = "sessions/" + s.id, done = s.doneDates.includes(date);
  const content = state.workouts.find(w => w.id === s.workoutId)?.content;
  // Au moment d'écrire, on repart de la version la plus récente : un autre appareil a pu la modifier.
  const latest = () => { const now = state.sessions.find(x => x.id === s.id); if (!now) throw new Error("Cette séance a été supprimée sur un autre appareil."); return now; };
  const act = async write => { if (await actions.save(write)) closeIf(token); };
  const skip = store => store.patch(path, { skippedDates: [...new Set([...latest().skippedDates, date])] });
  const token = openDialog(h("h2", {}, s.name),
    h("p", {}, `${formatDay(date)} à ${s.time}, ${s.minutes} min${s.weekly ? ", chaque semaine" : ""}`),
    content && h("p", { className: "box pre" }, content),
    h("div", { className: "actions" },
      button(done ? "Marquer non faite" : "Marquer faite", () => act(st => { const { doneDates } = latest(); return st.patch(path, { doneDates: done ? doneDates.filter(d => d !== date) : [...new Set([...doneDates, date])] }); }), { className: "primary" }),
      button("Déplacer", () => openForm("Déplacer la séance", [...when(date, s.time), ...(s.weekly ? [{ name: "all", label: "Déplacer aussi toutes les suivantes", type: "checkbox" }] : [])], v => actions.save(async st => {
        if (!s.weekly || v.all) {
          // La série garde son passé : elle s'arrête ici et une nouvelle prend la suite.
          if (!s.weekly) return st.patch(path, { date: v.date, time: v.time });
          const now = latest(), shift = daysBetween(date, v.date);
          await st.create("sessions", { ...copy(now), date: v.date, time: v.time, skippedDates: now.skippedDates.filter(d => d > date).map(d => addDays(d, shift)), ...(now.until && { until: addDays(now.until, shift) }) });
          return s.date === date ? st.remove(path) : st.patch(path, { until: date });
        }
        await st.create("sessions", { ...copy(s), date: v.date, time: v.time, weekly: false });
        await skip(st);
      }))),
      button(s.weekly ? "Annuler cette séance" : "Supprimer", () => act(s.weekly ? skip : st => st.remove(path)), { className: "danger" }),
      s.weekly && button("Arrêter la répétition", () => act(st => (s.date === date ? st.remove(path) : st.patch(path, { until: date }))), { className: "danger" }),
      button("Fermer", closeDialog)));
}
const copy = ({ workoutId, name, minutes, weekly }) => ({ workoutId, name, minutes, weekly, doneDates: [], skippedDates: [] });

function editWorkout(actions, w) {
  openForm(w ? "Modifier la séance type" : "Nouvelle séance type", [
    { name: "name", label: "Nom", value: w?.name, required: true },
    { name: "minutes", label: "Durée en minutes", type: "number", min: 5, max: 600, value: w?.minutes ?? 60, required: true },
    { name: "content", label: "Contenu, facultatif", type: "textarea", value: w?.content },
  ], v => actions.save(s => (w ? s.patch("workouts/" + w.id, v) : s.create("workouts", v))));
  if (w) document.querySelector("dialog .actions").append(button("Supprimer", async () => {
    if (await actions.save(s => s.remove("workouts/" + w.id))) closeDialog();
  }, { className: "danger" }));
}

const plan = (state, actions, w) => openForm(`Planifier « ${w.name} »`, [
  ...when(state.monday > state.today ? state.monday : state.today, "18:00"), { name: "weekly", label: "Répéter chaque semaine", type: "checkbox" },
], v => actions.save(s => s.create("sessions", { ...copy({ workoutId: w.id, name: w.name, minutes: w.minutes, weekly: v.weekly }), date: v.date, time: v.time })));

export function render(root, state, actions) {
  const courses = state.courses[state.monday]?.courses ?? [];
  const planned = weekDays(state.monday).flatMap(date => sessionsOn(state.sessions, date).map(s => [date, s]));
  root.replaceChildren(h("div", { className: "duo" },
    h("section", {}, h("h2", {}, "Séances prévues"), planned.length ? planned.map(([date, s]) => {
      const clash = conflicts(s, date, courses);
      return h("div", { className: "item sport" },
        button(s.name, () => openSession(state, actions, s, date), { className: "link", "aria-label": `${s.name}, ${formatDay(date)}` }),
        h("p", {}, `${formatDay(date)} à ${s.time}, ${s.minutes} min${s.doneDates.includes(date) ? ", faite" : ""}`),
        clash.length > 0 && h("p", { className: "alert" }, `Chevauche : ${clash.map(c => c.subject).join(", ")}`));
    }) : empty("Aucune séance cette semaine.")),
    h("section", {}, h("div", { className: "head" }, h("h2", {}, "Séances types"), button("Nouvelle séance type", () => editWorkout(actions))),
      state.workouts.length ? state.workouts.map(w => h("div", { className: "item sport" },
        button(w.name, () => editWorkout(actions, w), { className: "link", "aria-label": `Modifier ${w.name}` }), h("p", {}, `${w.minutes} min`),
        button("Planifier", () => plan(state, actions, w)))) : empty("Crée une séance type, puis planifie-la dans ta semaine."))));
}
