import { capital, formatDay } from "../dates.js";
import { applyItem } from "../ops.js";
import { arrange, courseNames, partsOf, resize } from "../planner.js";
import { courseColor, taskArt } from "./art.js";
import { button, closeDialog, closeIf, cover, empty, h, latest, openDialog, openForm } from "./dom.js";

const DURATIONS = [30, 60, 90, 120, 180, 240, 360, 480];
const length = n => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? " " + String(n % 60).padStart(2, "0") : ""}`);
const options = (values, chosen, name) => [...new Set([...values, ...(chosen ? [chosen] : [])])].map(v => [String(v), name(v)]);
// Une valeur absente des listes (cours terminé, durée particulière) reste proposée.
export const courseOptions = (state, chosen, none = "Sans cours") => [["", none], ...options(courseNames(state.courseDocs), chosen, v => v)];
export const minuteOptions = (chosen, none = "Ne pas placer dans la semaine") => [["", none], ...options(DURATIONS, chosen, length)];

// Modification d'une tâche, avec ses créneaux recalculés et placés.
export function withPlan(state, task, data) {
  const reset = "minutes" in data ? resize(task, data.minutes) : {}, next = applyItem(task, { type: "patch", data: { ...data, parts: reset } });
  const moves = arrange([...state.tasks.filter(t => t.id !== task.id), next], state.planContext())[task.id] ?? {};
  const parts = applyItem({ parts: reset }, { type: "merge", data: { parts: moves } }).parts;
  return { ...data, ...(Object.keys(parts).length && { parts }) };
}
const clean = ({ title, due, course, minutes }) => ({ title, due: due || null, course: course || null, minutes: +minutes || null });
export const createTask = (state, actions, values) => actions.save(s => {
  const task = { ...clean(values), done: false, createdAt: Date.now() }, blank = { ...task, id: "nouvelle", minutes: null };
  return s.create("tasks", { ...task, ...(task.minutes && withPlan(state, blank, { minutes: task.minutes })) });
});

const fields = (state, t) => [
  { name: "title", label: "Tâche", value: t.title, required: true }, { name: "course", label: "Cours, facultatif", value: t.course ?? "", options: courseOptions(state, t.course) },
  { name: "due", label: "Date, facultative", type: "date", value: t.due }, { name: "minutes", label: "Temps à prévoir", value: String(t.minutes ?? ""), options: minuteOptions(t.minutes) }];
export const addTask = (state, actions, preset) => openForm("Nouvelle tâche", fields(state, preset), v => createTask(state, actions, v));

function edit(state, actions, task) {
  openForm("Modifier la tâche", fields(state, task), (v, changed) => actions.save(s => {
    const now = latest(state.tasks, task.id, "tâche"), values = clean(v), data = Object.fromEntries(Object.keys(changed).map(k => [k, values[k]]));
    return s.patch("tasks/" + task.id, withPlan(state, now, data));
  }));
  document.querySelector("dialog .actions").append(button("Supprimer", async () => {
    if (await actions.save(s => s.remove("tasks/" + task.id))) closeDialog();
  }, { className: "danger" }));
}

const moment = p => `${formatDay(p.date, { weekday: "short", day: "numeric", month: "short" })} à ${p.time}`;
function details(t) {
  const parts = partsOf(t), left = parts.filter(p => !p.done), next = left.find(p => p.date), lost = left.filter(p => !p.date).length;
  const text = [t.course, parts.length > 0 && `${parts.length - left.length} sur ${parts.length}`, !t.done && next && `prochain ${moment(next)}`].filter(Boolean).join(" · ");
  return [text && h("p", { className: "meta" }, t.course && h("i", { style: `background:${courseColor(t.course)}` }), text),
    !t.done && lost > 0 && h("p", { className: "meta alert" }, `${lost} créneau${lost > 1 ? "x" : ""} sans place${t.due ? " avant la date" : ""}`)].filter(Boolean);
}

export function taskRow(state, actions, t) {
  const id = "task-" + t.id, late = !t.done && t.due && t.due < state.today;
  const when = t.due && (late ? "En retard, " : "") + formatDay(t.due, { day: "numeric", month: "short" });
  return h("div", { className: "check" + (t.done ? " done" : "") },
    h("input", { type: "checkbox", id, checked: t.done, onchange: e => actions.save(s => s.patch("tasks/" + t.id, { done: e.target.checked, doneAt: e.target.checked ? Date.now() : null })) }),
    h("div", {}, h("label", { htmlFor: id }, t.title), details(t)),
    button(when || "Modifier", () => edit(state, actions, t), { className: late ? "alert" : "", "aria-label": `Modifier « ${t.title} »${when ? ", " + when : ""}` }));
}

// Un créneau de travail, ouvert depuis le calendrier ou l'accueil.
export function openPart(state, actions, { task, part, rank, total }) {
  const path = "tasks/" + task.id, write = async make => { if (await actions.save(s => s.patch(path, make(latest(state.tasks, task.id, "tâche"))))) closeIf(token); };
  const set = data => ({ parts: { [part.key]: data } });
  const token = openDialog(cover(taskArt(), task.title),
    h("p", {}, `${capital(formatDay(part.date))} à ${part.time}, ${length(part.minutes)}`),
    h("p", { className: "note" }, [`Créneau ${rank} sur ${total}`, task.course, task.due && `à finir pour ${formatDay(task.due)}`].filter(Boolean).join(" · ")),
    h("div", { className: "actions" },
      button(part.done ? "Marquer non fait" : "C'est fait", () => write(now => {
        const last = !part.done && partsOf(now).every(p => p.done || p.key === part.key); // le dernier termine la tâche
        return { ...set({ done: !part.done }), ...(last ? { done: true, doneAt: Date.now() } : part.done && now.done ? { done: false, doneAt: null } : {}) };
      }), { className: "primary" }),
      button("Déplacer", () => openForm("Déplacer le créneau", [{ name: "date", label: "Jour", type: "date", value: part.date, required: true }, { name: "time", label: "Heure", type: "time", value: part.time, required: true }],
        v => actions.save(s => { latest(state.tasks, task.id, "tâche"); return s.patch(path, set({ date: v.date, time: v.time, pinned: true })); }))),
      button("Modifier la tâche", () => edit(state, actions, latest(state.tasks, task.id, "tâche")))));
}

const byDue = (a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || a.createdAt - b.createdAt;
function byDate(open, today) {
  return [["En retard", open.filter(t => t.due && t.due < today)], ["Aujourd'hui", open.filter(t => t.due === today)], ["À venir", open.filter(t => t.due > today)], ["Sans date", open.filter(t => !t.due)]];
}
function byCourse(open) {
  const names = [...new Set(open.map(t => t.course).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  return [...names.map(n => [n, open.filter(t => t.course === n)]), ["Sans cours", open.filter(t => !t.course)]];
}
export function render(root, state, actions) {
  const { today, tasks, sort } = state, open = tasks.filter(t => !t.done).sort(byDue), sortable = tasks.some(t => t.course);
  const groups = [...(sortable && sort === "cours" ? byCourse(open) : byDate(open, today)),
    ["Faites", tasks.filter(t => t.done).sort((a, b) => (b.doneAt ?? b.createdAt) - (a.doneAt ?? a.createdAt)).slice(0, 20)]].filter(([, list]) => list.length);
  root.replaceChildren(sortable ? h("div", { className: "switch", role: "group", "aria-label": "Tri" }, [["date", "Par date"], ["cours", "Par cours"]].map(([id, name]) => h("button", { type: "button", id: "sort-" + id, "aria-pressed": String(id === sort), onclick: () => actions.sort(id) }, name))) : "",
    ...(groups.length ? [h("div", { className: "lists" }, groups.map(([name, list]) => h("section", {}, h("div", { className: "head" }, h("h2", {}, name)), h("div", { className: "panel" }, list.map(t => taskRow(state, actions, t))))))]
      : [empty("Aucune tâche. Ajoute la première juste au-dessus.")]));
}
