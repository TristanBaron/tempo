// Semaine : calendrier vertical, en vue jour, 5 jours, week-end ou 7 jours.
import { capital, formatDay, parisParts, weekDays } from "../dates.js";
import { freeSlots, hourRange, lanes, minutesOf } from "../timeline.js";
import { thumb } from "./art.js";
import { empty, h } from "./dom.js";
import { coursesNotice, dayItems } from "./shared.js";
import { taskRow } from "./tasks.js";

const VIEWS = [["jour", "Jour"], ["semaine", "5 jours", 0, 5], ["weekend", "Week-end", 5, 7], ["tout", "7 jours", 0, 7]];
const length = n => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? " " + String(n % 60).padStart(2, "0") : ""}`);
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

function block({ item, start, minutes, lane, of }, first, now) {
  const past = now && item.end <= now, times = `${item.time} – ${item.end}`;
  return h(item.open ? "button" : "div", {
    className: `block ${item.kind}${past ? " past" : ""}${item.done ? " finished" : ""}`, ...(item.open && { type: "button", onclick: item.open }),
    "aria-label": item.aria ?? `${item.title}, ${times}`, title: `${item.title}, ${times}`,
    style: `--start:${start - first * 60};--length:${minutes};--lane:${lane};--of:${of};--tint:${item.color}`,
  }, thumb(item.art()), h("span", { className: "text" }, h("b", {}, item.title), h("span", { className: "info" }, item.kind === "cours" ? item.room : item.sub), item.alert && h("span", { className: "info alert" }, item.alert), h("span", { className: "hours" }, times)));
}

export function render(root, state, actions) {
  const days = weekDays(state.monday), now = parisParts(new Date()).time, single = state.view === "jour", [, , from = 0, to = 7] = VIEWS.find(([id]) => id === state.view);
  const shown = single ? [days[state.weekday]] : days.slice(from, to), selected = days[state.weekday];
  const items = shown.map(d => dayItems(state, actions, d, state.monday)), [first, last] = hourRange(items.flat());
  const tasks = shown.map(d => state.tasks.filter(t => t.due === d)), allDay = items.map(list => list.filter(i => !i.time));
  const dayButton = d => h("button", { type: "button", id: "pick-" + d, "aria-label": `Voir ${formatDay(d)}`, "aria-current": d === (single ? selected : state.today) ? "date" : null, className: d === state.today ? "today" : "",
    onclick: () => actions.show({ view: "jour", weekday: days.indexOf(d) }) }, formatDay(d, { weekday: "short" }), h("b", {}, String(+d.slice(8))));
  const chip = i => h("button", { type: "button", className: "chip", onclick: i.open }, i.title);
  const at = parisParts(new Date()).time, nowAt = minutesOf(at) - first * 60;

  root.replaceChildren(...[
    h("div", { className: "switch views", role: "group", "aria-label": "Vue" }, VIEWS.map(([id, name]) => h("button", { type: "button", id: "view-" + id, "aria-pressed": String(id === state.view), onclick: () => actions.show({ view: id }) }, name))),
    single && h("div", { className: "jump" }, days.map(dayButton)),
    single && h("section", { className: "dayhead" }, h("h2", {}, capital(formatDay(selected)))),
    single && tasks[0].length > 0 && h("section", {}, h("div", { className: "panel" }, tasks[0].map(t => taskRow(state, actions, t)))),
    single && allDay[0].length > 0 && h("section", { className: "chips" }, allDay[0].map(chip)),
    single && !items[0].length && !tasks[0].length && empty("Rien de prévu."),
    h("div", { className: "calendar" + (single ? " single" : ""), style: `--days:${shown.length};--hours:${last - first}` },
      !single && h("div", { className: "days" }, h("span"), shown.map(dayButton)),
      !single && (tasks.some(t => t.length) || allDay.some(a => a.length)) && h("div", { className: "extras" }, h("span"), shown.map((d, i) => h("div", {}, allDay[i].map(chip),
        tasks[i].length > 0 && h("button", { type: "button", className: "chip", "aria-label": `${plural(tasks[i].length, "tâche")}, ${formatDay(d)}`, onclick: () => actions.show({ view: "jour", weekday: days.indexOf(d) }) }, plural(tasks[i].length, "tâche"))))),
      h("div", { className: "grid" },
        h("div", { className: "scale", "aria-hidden": "true" }, Array.from({ length: last - first + 1 }, (_, i) => h("span", { style: `--start:${i * 60}` }, `${first + i} h`))),
        shown.map((d, i) => h("div", { className: "column" + (d === state.today ? " today" : "") },
          single && freeSlots(items[i]).map(f => h("span", { className: "free", style: `--start:${minutesOf(f.time) - first * 60};--length:${f.minutes}` }, h("span", {}, `${length(f.minutes)} libre${f.minutes >= 120 ? "s" : ""}`))),
          lanes(items[i]).map(b => block(b, first, d < state.today ? "24:00" : d === state.today ? now : "")),
          d === state.today && nowAt >= 0 && nowAt <= (last - first) * 60 && h("span", { className: "now-line", style: `--start:${nowAt}`, "aria-label": `Il est ${at}` }))))),
    coursesNotice(state, state.monday)].filter(Boolean));
}
