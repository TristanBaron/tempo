import { addDays, capital, formatDay, isWeekend, mondayOf, weekDays } from "../dates.js";
import { formatQty, groceryList } from "../groceries.js";
import { dayKcal, expectedSlots, mealId, SLOTS, validateWeek } from "../meals.js";
import { lowDays, sparesFor, useSpare } from "../spares.js";
import { mealArt } from "./art.js";
import { card, row } from "./cards.js";
import { button, closeIf, cover, empty, h, openDialog } from "./dom.js";

const NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
const inWeek = (state, monday) => state.meals.filter(m => m.date >= monday && m.date <= addDays(monday, 6));

const kcalText = n => n.toLocaleString("fr-FR") + " kcal";
const facts = m => [`${m.minutes} min`, kcalText(m.kcal), `${m.protein} g de protéines`];
const recipe = (ingredients, steps) => [
  h("h3", {}, "Ingrédients"), h("div", {}, ingredients.map(i => h("div", { className: "ing" }, h("span", {}, i.name), h("span", {}, formatQty(i.qty, i.unit))))),
  h("h3", {}, "Préparation"), h("ol", {}, steps.map(s => h("li", {}, s)))];

export function openRecipe(state, actions, m) {
  const monday = mondayOf(m.date), week = inWeek(state, monday);
  const source = week.find(x => mealId(x) === m.batchOf), twin = source ?? week.find(x => x.batchOf === mealId(m));
  // Un shake de semaine ne s'échange qu'avec un autre jour de semaine.
  const days = weekDays(monday).filter(d => d !== m.date && expectedSlots(d).includes(m.slot) && (m.slot !== "matin" || isWeekend(d) === isWeekend(m.date)));
  const token = openDialog(cover(mealArt(m, source), m.title),
    h("p", { className: "note" }, `${NAMES[m.slot]}, ${formatDay(m.date)}`),
    h("div", { className: "chips" }, facts(m).map(t => h("span", {}, t)),
      m.tolerance !== "aucune" && h("span", { className: "alert" }, `Contient un peu de ${m.tolerance}`)),
    twin && h("p", { className: "note", style: "margin-top:14px" }, source ? `Portion déjà cuisinée ${formatDay(source.date)}.` : `Prépare deux portions, la seconde est pour ${formatDay(twin.date)}.`),
    ...recipe((source ?? m).ingredients, m.steps),
    h("div", { className: "field", style: "margin-top:20px" }, h("label", { htmlFor: "move" }, "Déplacer vers"),
      h("select", { id: "move", onchange: async e => { if (await actions.swap(m, `${e.target.value}_${m.slot}`)) closeIf(token); else e.target.value = ""; } },
        h("option", { value: "" }, "Choisir un jour, les deux plats s'échangent"), days.map(d => h("option", { value: d }, formatDay(d))))),
    h("div", { className: "actions" },
      m.date >= state.today && button("Changer ce plat", () => openSpares(state, actions, m)),
      button(m.favorite ? "Retirer des favoris" : "Ajouter aux favoris", async () => { if (await actions.save(s => s.patch("meals/" + mealId(m), { favorite: !m.favorite }))) closeIf(token); })));
}

function openSpares(state, actions, m) {
  const list = sparesFor(m, state.spares, state.today);
  openDialog(h("h2", {}, "Changer ce plat"),
    h("p", { className: "note" }, `À la place de « ${m.title} », ${formatDay(m.date)}.`),
    list.length ? h("div", { className: "choices" }, list.map(s => h("button", { type: "button", className: "choice", onclick: () => openSpare(state, actions, m, s) }, h("b", {}, s.title), h("span", {}, facts(s).join(" · "))))) : empty("Pas de plat de remplacement pour ce repas."),
    h("p", { className: "note" }, "De nouveaux plats arrivent chaque vendredi avec les menus."),
    h("div", { className: "actions" }, button("Retour", () => openRecipe(state, actions, m))));
}
// La recette est montrée avant de confirmer, avec tout ce que le changement entraîne.
function openSpare(state, actions, m, spare) {
  const items = useSpare(m, spare, state.meals, state.today), dishes = items.filter(i => i.data).map(i => i.data), mine = dishes.find(d => mealId(d) === mealId(m));
  const token = openDialog(cover(mealArt(spare), spare.title),
    h("div", { className: "chips" }, facts(spare).map(t => h("span", {}, t))),
    ...dishes.filter(d => d !== mine).map(d => h("p", { className: "note", style: "margin-top:14px" }, `Le repas du ${formatDay(d.date)} change aussi : c'est le même plat, cuisiné en une fois.`)),
    ...lowDays(items, state.meals, state.settings).map(d => h("p", { className: "alert", style: "margin-top:14px" }, `${capital(formatDay(d.date))} passerait à ${kcalText(d.kcal)}, sous ton minimum de ${state.settings.kcalMin.toLocaleString("fr-FR")}.`)),
    ...recipe(dishes[0].ingredients, mine.steps),
    h("div", { className: "actions" },
      button("Choisir ce plat", async () => { if (await actions.replace(m, spare, items)) closeIf(token); }, { className: "primary" }),
      button("Voir les autres", () => openSpares(state, actions, m))));
}

export const lateNotice = state => state.late && h("p", { className: "panel pad alert", style: "margin-bottom:28px" }, "Les menus de la semaine prochaine ne sont pas arrivés. Relance la tâche depuis Claude.");

const tabs = view => h("div", { className: "switch" }, [["repas", "Menus"], ["courses", "Courses"]].map(([id, name]) =>
  h("a", { href: "#" + id, "aria-current": id === view ? "page" : null }, name)));

function menus(state, actions, week) {
  const problems = state.settings ? validateWeek(state.meals, state.settings, state.monday) : [];
  const missing = weekDays(state.monday).flatMap(d => expectedSlots(d).map(s => `${d}_${s}`)).filter(id => !week.some(m => mealId(m) === id));
  return [
    missing.length > 0 && state.settings && h("div", { className: "panel pad", style: "margin-bottom:28px" }, h("p", {}, `Il manque ${missing.length} repas cette semaine.`)),
    problems.length > 0 && h("details", { id: "points", className: "panel pad", style: "margin-bottom:28px" }, h("summary", {}, `${problems.length} point${problems.length > 1 ? "s" : ""} à vérifier dans ces menus`),
      h("ul", {}, problems.map(p => h("li", {}, p.replace(/\d{4}-\d\d-\d\d/, d => formatDay(d)))))),
    h("section", {}, h("div", { className: "head" }, h("h2", {}, "Énergie par jour", state.settings?.kcalTarget && h("small", {}, `objectif ${state.settings.kcalTarget.toLocaleString("fr-FR")} kcal`))), energy(state, week)),
    ...[["Dîners", m => m.slot === "soir"], ["Matins", m => m.slot === "matin"], ["Collations", m => m.slot === "collation"], ["Midis du week-end", m => m.slot === "midi"]].map(([title, keep]) => {
      const list = week.filter(keep).sort((a, b) => a.date.localeCompare(b.date));
      return list.length > 0 && row(title, title, list.map(m => card({
        title: m.title, tag: capital(formatDay(m.date, { weekday: "long" })), past: m.date < state.today, art: () => mealArt(m, week.find(x => mealId(x) === m.batchOf)), open: () => openRecipe(state, actions, m),
        sub: `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal${m.batchOf ? " · déjà cuisiné" : ""}${m.favorite ? " · favori" : ""}`, alert: m.tolerance !== "aucune" && `Un peu de ${m.tolerance}`,
      })));
    })];
}
function energy(state, week) {
  const { kcalTarget: target = 1, kcalMin = 0 } = state.settings ?? {};
  return h("div", { className: "panel pad" }, h("div", { className: "energy" }, weekDays(state.monday).map(d => {
    const total = dayKcal(week, d, state.settings ?? {});
    return h("div", { className: (d === state.today ? "now " : "") + (total < kcalMin ? "low" : "") }, h("div", { className: "col" }, h("i", { style: `width:${Math.min(100, total / target * 100)}%` })), h("b", {}, total.toLocaleString("fr-FR")), formatDay(d, { weekday: "short" }));
  })), h("p", { className: "note" }, "CROUS compris du lundi au vendredi."));
}

function groceries(state, actions, week) {
  const checked = state.groceries.find(g => g.id === state.monday)?.checked ?? {};
  return [h("div", { className: "lists" }, groceryList(week).map(({ aisle, items }) => h("section", {}, h("div", { className: "head" }, h("h2", {}, aisle)), h("div", { className: "panel" }, items.map(i => {
    const had = checked[i.key] ?? 0, ok = had > 0 && had >= i.qty - 1e-6, id = "g-" + i.key;
    return h("div", { className: "check" + (ok ? " done" : "") },
      h("input", { type: "checkbox", id, checked: ok, onchange: e => actions.save(s => s.merge("groceries/" + state.monday, { checked: { [i.key]: e.target.checked ? i.qty : 0 } })) }),
      h("label", { htmlFor: id }, i.name), h("span", { className: "side" }, formatQty(i.qty, i.unit), had > 0 && !ok && h("div", {}, `déjà ${formatQty(had, i.unit)}`)));
  })))))];
}

export function render(root, state, actions) {
  const week = inWeek(state, state.monday), view = state.tab;
  root.replaceChildren(tabs(view), lateNotice(state) || "", ...(state.invalidMeals ? [h("p", { className: "alert" }, `${state.invalidMeals} repas illisible${state.invalidMeals > 1 ? "s" : ""}, à compléter ou à recréer.`)] : []), ...(week.length
    ? (view === "courses" ? groceries : menus)(state, actions, week).filter(Boolean)
    : [h("div", { className: "panel pad", style: "margin-bottom:28px" }, empty("Pas encore de menus pour cette semaine. Ils sont créés chaque vendredi pour la semaine suivante."),
        !state.settings && h("p", {}, "Renseigne d'abord tes critères dans les réglages."))]));
}
