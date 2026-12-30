// Cartes et rangées qui défilent, communes à tous les écrans.
import { h } from "./dom.js";
import { icon } from "./icons.js";

export const bar = value => h("span", { className: "bar", role: "progressbar", "aria-label": "Avancement", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(value * 100)) },
  h("span", { style: `width:${Math.round(value * 100)}%` }));

// item : {title, sub, art, tag, done, past, progress, alert, open, aria}
export function card(item) {
  return h(item.open ? "button" : "div", { className: "card" + (item.past ? " past" : ""), ...(item.open && { type: "button", onclick: item.open, "aria-label": item.aria }) },
    h("span", { className: "pic" }, item.art(), item.tag && h("span", { className: "tag" }, item.tag), item.done && h("span", { className: "tick" }, icon("tasks")), item.progress > 0 && item.progress < 1 && bar(item.progress)),
    h("span", { className: "name" }, item.title), item.sub && h("span", { className: "sub" }, item.sub), item.alert && h("span", { className: "sub alert" }, item.alert));
}

// id sert à retrouver la position de défilement après une mise à jour.
export function row(id, title, items, { small, tools } = {}) {
  const line = h("div", { className: "scrollrow", "data-row": id }, items);
  const move = way => line.scrollBy({ left: way * line.clientWidth * .8 });
  return h("section", { id: "row-" + id }, h("div", { className: "head" }, h("h2", {}, title, small && h("small", {}, small)),
    h("div", { className: "tools" }, tools, items.length > 1 && [["left", -1, "Reculer"], ["right", 1, "Avancer"]].map(([name, way, text]) =>
      h("button", { type: "button", className: "round scroller", "aria-label": `${text} : ${title}`, onclick: () => move(way) }, icon(name))))), line);
}
export const iconButton = (name, label, onclick, props = {}) => h("button", { type: "button", className: "round", "aria-label": label, onclick, ...props }, icon(name));
