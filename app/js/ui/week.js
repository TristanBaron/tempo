import { capital, formatDay, parisParts, weekDays } from "../dates.js";
import { card, row } from "./cards.js";
import { empty, h } from "./dom.js";
import { coursesNotice, dayItems, toCard } from "./shared.js";
import { taskRow } from "./tasks.js";

export function render(root, state, actions) {
  const days = weekDays(state.monday), now = parisParts(new Date()).time;
  root.replaceChildren(
    h("div", { className: "jump" }, days.map(d => h("button", { type: "button", "aria-label": `Aller à ${formatDay(d)}`, "aria-current": d === state.today ? "date" : null,
      onclick: () => document.getElementById("day-" + d)?.scrollIntoView({ block: "start", behavior: "smooth" }) }, formatDay(d, { weekday: "short" }), h("b", {}, String(+d.slice(8)))))),
    ...days.map(date => {
      const items = dayItems(state, actions, date, state.monday), tasks = state.tasks.filter(t => t.due === date);
      return h("div", { id: "day-" + date, className: "day" },
        row(date, capital(formatDay(date)), items.map(i => card(toCard(i, date === state.today ? now : ""))), { small: date === state.today && "Aujourd'hui" }),
        tasks.length > 0 && h("section", {}, h("div", { className: "panel" }, tasks.map(t => taskRow(state, actions, t)))),
        !items.length && !tasks.length && h("section", {}, empty("Rien de prévu.")));
    }), coursesNotice(state, state.monday));
}
