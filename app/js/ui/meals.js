import { addDays, capital, formatDay, isWeekend, mondayOf, weekDays } from "../dates.js";
import { formatQty, groceryList } from "../groceries.js";
import { expectedSlots, mealId, SLOTS, validateWeek } from "../meals.js";
import { mealArt } from "./art.js";
import { card, row } from "./cards.js";
import { button, closeIf, cover, empty, h, openDialog } from "./dom.js";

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
    change.style.minWidth = change.offsetWidth + "px"; // Largeur gardée : sinon les boutons bougent et un double appui touche le voisin.
    change.textContent = "Recherche…";
    if (await actions.replaceMeal(m)) return closeIf(token);
    change.disabled = false;
    change.textContent = "Changer ce plat";
  }, { className: "primary" });
  const token = openDialog(cover(mealArt(m, source), m.title),
    h("p", { className: "note" }, `${NAMES[m.slot]}, ${formatDay(m.date)}`),
    h("div", { className: "chips" }, h("span", {}, `${m.minutes} min`), h("span", {}, `${m.kcal.toLocaleString("fr-FR")} kcal`), h("span", {}, `${m.protein} g de protéines`),
      m.tolerance !== "aucune" && h("span", { className: "alert" }, `Contient un peu de ${m.tolerance}`)),
    twin && h("p", { className: "note", style: "margin-top:14px" }, source ? `Portion déjà cuisinée ${formatDay(source.date)}.` : `Prépare deux portions, la seconde est pour ${formatDay(twin.date)}.`),
    twin && h("p", { className: "note" }, "Si tu changes ce plat, les deux repas changent."),
    h("h3", {}, "Ingrédients"),
    h("div", {}, (source ?? m).ingredients.map(i => h("div", { className: "ing" }, h("span", {}, i.name), h("span", {}, formatQty(i.qty, i.unit))))),
    h("h3", {}, "Préparation"), h("ol", {}, m.steps.map(s => h("li", {}, s))),
    h("div", { className: "field", style: "margin-top:20px" }, h("label", { htmlFor: "move" }, "Déplacer vers"),
      h("select", { id: "move", onchange: async e => { if (await actions.swap(m, `${e.target.value}_${m.slot}`)) closeIf(token); else e.target.value = ""; } },
        h("option", { value: "" }, "Choisir un jour, les deux plats s'échangent"), days.map(d => h("option", { value: d }, formatDay(d))))),
    h("div", { className: "actions" }, change,
      button(m.favorite ? "Retirer des favoris" : "Ajouter aux favoris", async () => { if (await actions.save(s => s.patch("meals/" + mealId(m), { favorite: !m.favorite }))) closeIf(token); })));
}

const generateButton = (state, actions, text) => button(state.busy ?? text, () => actions.generate(state.monday), { className: "primary", disabled: !!state.busy });

const tabs = view => h("div", { className: "switch" }, [["repas", "Menus"], ["courses", "Courses"]].map(([id, name]) =>
  h("a", { href: "#" + id, "aria-current": id === view ? "page" : null }, name)));

function menus(state, actions, week) {
  const problems = state.settings ? validateWeek(state.meals, state.settings, state.monday) : [];
  const missing = weekDays(state.monday).flatMap(d => expectedSlots(d).map(s => `${d}_${s}`)).filter(id => !week.some(m => mealId(m) === id));
  return [
    missing.length > 0 && state.settings && h("div", { className: "panel pad", style: "margin-bottom:28px" }, h("p", {}, `Il manque ${missing.length} repas cette semaine.`), generateButton(state, actions, "Compléter la semaine")),
    problems.length > 0 && h("details", { className: "panel pad", style: "margin-bottom:28px" }, h("summary", {}, `${problems.length} point${problems.length > 1 ? "s" : ""} à vérifier dans ces menus`),
      h("ul", {}, problems.map(p => h("li", {}, p.replace(/\d{4}-\d\d-\d\d/, d => formatDay(d)))))),
    h("section", {}, h("div", { className: "head" }, h("h2", {}, "Énergie par jour", state.settings && h("small", {}, `objectif ${state.settings.kcalTarget.toLocaleString("fr-FR")} kcal`))), energy(state, week)),
    ...[["Dîners", m => m.slot === "soir"], ["Matins", m => m.slot === "matin"], ["Collations", m => m.slot === "collation"], ["Midis du week-end", m => m.slot === "midi"]].map(([title, keep]) => {
      const list = week.filter(keep).sort((a, b) => a.date.localeCompare(b.date));
      return list.length > 0 && row(title, title, list.map(m => card({
        title: m.title, tag: capital(formatDay(m.date, { weekday: "long" })), past: m.date < state.today, art: () => mealArt(m, week.find(x => mealId(x) === m.batchOf)), open: () => openRecipe(state, actions, m),
        sub: `${m.minutes} min · ${m.kcal.toLocaleString("fr-FR")} kcal${m.batchOf ? " · déjà cuisiné" : ""}${m.favorite ? " · favori" : ""}`, alert: m.tolerance !== "aucune" && `Un peu de ${m.tolerance}`,
      })));
    })];
}
function energy(state, week) {
  const { kcalTarget: target = 1, kcalMin = 0, kcalCrous = 0 } = state.settings ?? {};
  return h("div", { className: "panel pad" }, h("div", { className: "energy" }, weekDays(state.monday).map(d => {
    const total = week.filter(m => m.date === d).reduce((n, m) => n + m.kcal, isWeekend(d) ? 0 : kcalCrous);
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
  root.replaceChildren(tabs(view), ...(state.invalidMeals ? [h("p", { className: "alert" }, `${state.invalidMeals} repas illisible${state.invalidMeals > 1 ? "s" : ""}, à compléter ou à recréer.`)] : []), ...(week.length
    ? (view === "courses" ? groceries : menus)(state, actions, week).filter(Boolean)
    : [h("div", { className: "panel pad", style: "margin-bottom:28px" }, empty("Pas encore de menus pour cette semaine. Ils sont créés chaque vendredi pour la semaine suivante."),
        state.settings ? generateButton(state, actions, "Générer la semaine") : h("p", {}, "Renseigne d'abord tes critères dans les réglages."))]));
}
