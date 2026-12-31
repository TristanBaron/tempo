import { formatDay } from "../dates.js";
import { button, closeDialog, empty, h, latest, openForm } from "./dom.js";

function edit(state, actions, task) {
  openForm("Modifier la tâche", [
    { name: "title", label: "Tâche", value: task.title, required: true }, { name: "due", label: "Date, facultative", type: "date", value: task.due },
  ], (v, changed) => actions.save(s => { latest(state.tasks, task.id, "tâche"); return s.patch("tasks/" + task.id, { ...changed, ...("due" in changed && { due: v.due || null }) }); }));
  document.querySelector("dialog .actions").append(button("Supprimer", async () => {
    if (await actions.save(s => s.remove("tasks/" + task.id))) closeDialog();
  }, { className: "danger" }));
}

export function taskRow(state, actions, t) {
  const id = "task-" + t.id, late = !t.done && t.due && t.due < state.today;
  const when = t.due && (late ? "En retard, " : "") + formatDay(t.due, { day: "numeric", month: "short" });
  return h("div", { className: "check" + (t.done ? " done" : "") },
    h("input", { type: "checkbox", id, checked: t.done, onchange: e => actions.save(s => s.patch("tasks/" + t.id, { done: e.target.checked, doneAt: e.target.checked ? Date.now() : null })) }),
    h("label", { htmlFor: id }, t.title),
    button(when || "Modifier", () => edit(state, actions, t), { className: late ? "alert" : "", "aria-label": `Modifier « ${t.title} »${when ? ", " + when : ""}` }));
}

export function render(root, state, actions) {
  const { today, tasks } = state, open = tasks.filter(t => !t.done).sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "") || a.createdAt - b.createdAt);
  const groups = [
    ["En retard", open.filter(t => t.due && t.due < today)], ["Aujourd'hui", open.filter(t => t.due === today)],
    ["À venir", open.filter(t => t.due > today)], ["Sans date", open.filter(t => !t.due)],
    ["Faites", tasks.filter(t => t.done).sort((a, b) => (b.doneAt ?? b.createdAt) - (a.doneAt ?? a.createdAt)).slice(0, 20)],
  ].filter(([, list]) => list.length);
  root.replaceChildren(...(groups.length ? [h("div", { className: "lists" }, groups.map(([name, list]) => h("section", {}, h("div", { className: "head" }, h("h2", {}, name)), h("div", { className: "panel" }, list.map(t => taskRow(state, actions, t))))))]
    : [empty("Aucune tâche. Ajoute la première juste au-dessus.")]));
}
