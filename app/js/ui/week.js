import { capital, formatDay, weekDays } from "../dates.js";
import { empty, h } from "./dom.js";
import { coursesNotice, dayItems, itemBody } from "./shared.js";
import { taskRow } from "./tasks.js";

export function render(root, state, actions) {
  root.replaceChildren(coursesNotice(state, state.monday), h("div", { className: "days" }, weekDays(state.monday).map(date => {
    const items = dayItems(state, actions, date, state.monday), tasks = state.tasks.filter(t => t.due === date);
    return h("section", { className: "day" + (date === state.today ? " today" : "") },
      h("h2", {}, capital(formatDay(date)), date === state.today && h("small", {}, "Aujourd'hui")),
      items.map(i => h("div", { className: `row ${i.kind}` }, h("time", {}, i.time || "Jour", i.end && h("small", {}, i.end)), h("div", {}, itemBody(i)))),
      tasks.map(t => taskRow(state, actions, t)),
      !items.length && !tasks.length && empty("Rien de prévu."));
  })));
}
