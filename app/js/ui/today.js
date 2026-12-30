import { mondayOf, parisParts } from "../dates.js";
import { empty, h } from "./dom.js";
import { coursesNotice, dayItems, itemBody } from "./shared.js";
import { taskRow } from "./tasks.js";

export function render(root, state, actions) {
  const { today } = state, monday = mondayOf(today), now = parisParts(new Date()).time;
  const items = dayItems(state, actions, today, monday);
  const due = state.tasks.filter(t => t.due && (t.done ? t.due === today : t.due <= today)).sort((a, b) => a.done - b.done || a.due.localeCompare(b.due));
  root.replaceChildren(h("div", { className: "duo" },
    h("section", {}, h("h2", {}, "Ta journée"),
      items.length ? items.map(i => h("div", { className: `row ${i.kind}${i.end && i.end <= now ? " past" : ""}` },
        h("time", {}, i.time || "Jour", i.end && h("small", {}, i.end)), h("div", {}, itemBody(i)))) : empty("Rien de prévu aujourd'hui."),
      coursesNotice(state, monday)),
    h("section", {}, h("h2", {}, "À faire"),
      due.length ? due.map(t => taskRow(state, actions, t)) : empty("Aucune tâche pour aujourd'hui."))));
}
