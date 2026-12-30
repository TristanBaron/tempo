import { addDays, capital, formatDay, isWeekend, mondayOf, weekDays } from "../dates.js";
import { formatQty, groceryList } from "../groceries.js";
import { expectedSlots, mealId, SLOTS, validateWeek } from "../meals.js";
import { button, closeDialog, closeIf, empty, h, openDialog } from "./dom.js";

const NAMES = { matin: "Matin", midi: "Midi", collation: "Collation", soir: "Dîner" };
const inWeek = (state, monday) => state.meals.filter(m => m.date >= monday && m.date <= addDays(monday, 6));

export function openRecipe(state, actions, m) {
  const monday = mondayOf(m.date), week = inWeek(state, monday);
  const source = week.find(x => mealId(x) === m.batchOf), twin = source ?? week.find(x => x.batchOf === mealId(m));
  // Un shake de semaine ne s'échange qu'avec un autre jour de semaine.
  const days = weekDays(monday).filter(d => d !== m.date && expectedSlots(d).includes(m.slot) && (m.slot !== "matin" || isWeekend(d) === isWeekend(m.date)));
  const change = button("Changer ce plat", async () => {
    if (change.disabled) return;
    change.disabled = true;
    change.textContent = "Claude cherche…";
    if (await actions.replaceMeal(m)) return closeIf(token);
    change.disabled = false;
    change.textContent = "Changer ce plat";
  }, { className: "primary" });
  const token = openDialog(h("h2", {}, m.title),
    h("p", { className: "note" }, `${NAMES[m.slot]}, ${formatDay(m.date)}`),
    h("p", {}, h("span", {}, `${m.minutes} min`), " · ", h("span", {}, `${m.kcal.toLocaleString("fr-FR")} kcal`), " · ", h("span", {}, `${m.protein} g de protéines`)),
    m.tolerance !== "aucune" && h("p", { className: "alert" }, `Contient un peu de ${m.tolerance}`),
    twin && h("p", { className: "note" }, source ? `Portion déjà cuisinée ${formatDay(source.date)}.` : `Prépare deux portions, la seconde est pour ${formatDay(twin.date)}.`),
    twin && h("p", { className: "note" }, "Si tu changes ce plat, les deux repas changent."),
    h("h3", {}, "Ingrédients"),
    h("div", {}, (source ?? m).ingredients.map(i => h("div", { className: "ing" }, h("span", {}, i.name), h("span", {}, formatQty(i.qty, i.unit))))),
    h("h3", {}, "Préparation"), h("ol", {}, m.steps.map(s => h("li", {}, s))),
    h("div", { className: "field", style: "margin-top:20px" }, h("label", { htmlFor: "move" }, "Déplacer vers"),
      h("select", { id: "move", onchange: async e => { if (await actions.swap(m, `${e.target.value}_${m.slot}`)) closeIf(token); else e.target.value = ""; } },
        h("option", { value: "" }, "Choisir un jour, les deux plats s'échangent"), days.map(d => h("option", { value: d }, formatDay(d))))),
    h("div", { className: "actions" }, change,
      button(m.favorite ? "Retirer des favoris" : "Ajouter aux favoris", async () => { if (await actions.save(s => s.patch("meals/" + mealId(m), { favorite: !m.favorite }))) closeIf(token); }),
      button("Fermer", closeDialog)));
}

const generateButton = (state, actions, text) => button(state.busy ?? text, () => actions.generate(state.monday), { className: "primary", disabled: !!state.busy });

const tabs = view => h("div", { className: "switch" }, [["repas", "Menus"], ["courses", "Courses"]].map(([id, name]) =>
  h("a", { href: "#" + id, "aria-current": id === view ? "page" : null }, name)));

function menus(state, actions, week) {
  const problems = state.settings ? validateWeek(state.meals, state.settings, state.monday) : [];
  const missing = weekDays(state.monday).flatMap(d => expectedSlots(d).map(s => `${d}_${s}`)).filter(id => !week.some(m => mealId(m) === id));
  return [
    missing.length > 0 && state.settings && h("div", { className: "box" }, h("p", {}, `Il manque ${missing.length} repas cette semaine.`), generateButton(state, actions, "Compléter la semaine")),
    problems.length > 0 && h("details", { className: "box" }, h("summary", {}, `${problems.length} point${problems.length > 1 ? "s" : ""} à vérifier dans ces menus`),
      h("ul", {}, problems.map(p => h("li", {}, p.replace(/\d{4}-\d\d-\d\d/, d => formatDay(d)))))),
    h("div", { className: "days" }, weekDays(state.monday).map(date => {
      const meals = week.filter(m => m.date === date).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
      const total = meals.reduce((n, m) => n + m.kcal, isWeekend(date) ? 0 : state.settings?.kcalCrous ?? 0);
      return h("section", { className: "day" + (date === state.today ? " today" : "") }, h("h2", {}, capital(formatDay(date)), h("small", {}, `${total.toLocaleString("fr-FR")} kcal`)),
        meals.map(m => h("div", { className: "item repas" }, h("span", { className: "kind" }, NAMES[m.slot] + (m.favorite ? ", favori" : "")),
          h("div", {}, button(m.title, () => openRecipe(state, actions, m), { className: "link" })),
          h("p", {}, `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal${m.tolerance === "aucune" ? "" : ` · un peu de ${m.tolerance}`}${m.batchOf ? " · déjà cuisiné" : ""}`))),
        !isWeekend(date) && h("p", { className: "note" }, "Midi au CROUS"));
    }))];
}

function groceries(state, actions, week) {
  const checked = state.groceries.find(g => g.id === state.monday)?.checked ?? {};
  return groceryList(week).map(({ aisle, items }) => h("section", {}, h("h2", {}, aisle), items.map(i => {
    const had = checked[i.key] ?? 0, ok = had > 0 && had >= i.qty - 1e-6, id = "g-" + i.key;
    return h("div", { className: "check" + (ok ? " done" : "") },
      h("input", { type: "checkbox", id, checked: ok, onchange: e => actions.save(s => s.merge("groceries/" + state.monday, { checked: { [i.key]: e.target.checked ? i.qty : 0 } })) }),
      h("label", { htmlFor: id }, i.name), h("span", { className: "side" }, formatQty(i.qty, i.unit), had > 0 && !ok && h("div", {}, `déjà ${formatQty(had, i.unit)}`)));
  })));
}

export function render(root, state, actions) {
  const week = inWeek(state, state.monday), view = state.tab;
  root.replaceChildren(tabs(view), ...(state.invalidMeals ? [h("p", { className: "alert" }, `${state.invalidMeals} repas illisible${state.invalidMeals > 1 ? "s" : ""}, à compléter ou à recréer.`)] : []), ...(week.length
    ? (view === "courses" ? groceries : menus)(state, actions, week).filter(Boolean)
    : [h("div", { className: "box" }, empty("Pas encore de menus pour cette semaine. Ils sont créés chaque vendredi pour la semaine suivante."),
        state.settings ? generateButton(state, actions, "Générer la semaine") : h("p", {}, "Renseigne d'abord tes critères dans les réglages."))]));
}
