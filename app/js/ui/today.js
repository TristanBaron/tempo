import { addDays, capital, formatDay, mondayOf, parisParts, weekDays } from "../dates.js";
import { groceryList } from "../groceries.js";
import { SLOTS } from "../meals.js";
import { EVENING, progress, spotlight, timing } from "../next.js";
import { sessionsOn } from "../sport.js";
import { marketArt, mealArt, nightArt, sportArt, taskArt } from "./art.js";
import { bar, card, row } from "./cards.js";
import { button, empty, h } from "./dom.js";
import { lateNotice } from "./meals.js";
import { coursesNotice, dayItems, mealItem, sourceOf, toCard } from "./shared.js";
import { taskRow } from "./tasks.js";

function hero(items, now) {
  const item = spotlight(items, now);
  if (!item) return h("section", { className: "hero" }, nightArt(), h("div", {}, h("p", { className: "when" }, items.length ? "C'est tout pour aujourd'hui" : "Journée libre"), h("h2", {}, items.length ? `Profite de ta ${now < EVENING ? "journée" : "soirée"}` : "Rien de prévu")));
  const done = progress(item, now);
  return h("section", { className: "hero" }, item.art(), h("div", {},
    h("p", { className: "when" }, timing(item, now)), h("h2", {}, item.title), h("p", {}, [item.label, item.sub].filter(Boolean).join(" · ")), done > 0 && bar(done),
    h("div", { className: "actions" }, item.open && button({ sport: "Voir la séance", cours: "Voir le cours", repas: "Voir la recette", tache: "Voir le créneau" }[item.kind], item.open, { className: "primary" }), button("Ma semaine", () => (location.hash = "semaine")))));
}

const tile = (hash, title, sub, art) => h("a", { className: "card tile", href: "#" + hash }, h("span", { className: "pic" }, art, h("b", {}, title)), h("span", { className: "sub" }, sub));

export function render(root, state, actions) {
  const { today } = state, monday = mondayOf(today), now = parisParts(new Date()).time;
  const items = dayItems(state, actions, today, monday), week = state.meals.filter(m => mondayOf(m.date) === monday);
  const due = state.tasks.filter(t => t.due && (t.done ? t.due === today : t.due <= today)).sort((a, b) => a.done - b.done || a.due.localeCompare(b.due));
  const coming = state.meals.filter(m => m.date > today && m.date <= addDays(today, 4)).sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const checked = state.groceries.find(g => g.id === monday)?.checked ?? {};
  const left = groceryList(week).flatMap(a => a.items).filter(i => !(checked[i.key] >= i.qty - 1e-6)).length;
  const sessions = weekDays(monday).reduce((n, d) => n + sessionsOn(state.sessions, d).length, 0), open = state.tasks.filter(t => !t.done).length;
  const dinner = week.find(m => m.date >= today && m.slot === "soir") ?? week[0], count = (n, one, many) => (n ? `${n} ${n > 1 ? many : one}` : `Aucun${/^(séance|tâche)/.test(one) ? "e" : ""} ${one}`);
  root.replaceChildren(hero(items, now), lateNotice(state) || "",
    items.length ? row("journee", "Ta journée", items.map(i => card(toCard(i, now)))) : "",
    h("section", {}, h("div", { className: "head" }, h("h2", {}, "À faire")), due.length ? h("div", { className: "panel" }, due.map(t => taskRow(state, actions, t))) : empty("Aucune tâche pour aujourd'hui.")),
    row("espaces", "Mes espaces", [
      tile("repas", "Menus", count(week.length, "repas prévu", "repas prévus"), dinner ? mealArt(dinner, sourceOf(state, dinner)) : marketArt()),
      tile("courses", "Courses", count(left, "article à acheter", "articles à acheter"), marketArt()),
      tile("sport", "Sport", count(sessions, "séance cette semaine", "séances cette semaine"), sportArt("")),
      tile("taches", "Tâches", count(open, "tâche en cours", "tâches en cours"), taskArt()),
    ]),
    coming.length ? row("avenir", "Repas à venir", coming.map(m => { const i = mealItem(state, actions, m); return card({ ...i, tag: capital(formatDay(m.date, { weekday: "long" })), sub: `${i.label} · ${i.sub}` }); })) : "",
    coursesNotice(state, monday));
}
