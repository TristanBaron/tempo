import { detect, plain } from "./allergens.js";
import { addDays, isDate, isWeekend, mondayOf, weekDays } from "./dates.js";

export { plain };

export const SLOTS = ["matin", "midi", "collation", "soir"];
export const UNITS = ["g", "ml", "pièce"];
export const AISLES = ["Fruits et légumes", "Viandes et poissons", "Œufs et frais", "Épicerie", "Boissons végétales", "Surgelés", "Autres"];
const TOLERANCES = ["aucune", "gluten", "lactose"];
export const mealId = m => `${m.date}_${m.slot}`;
// Ordre des repas dans le temps : « collation » vient après « matin », pas avant comme dans l'alphabet.
const order = id => { const [date, slot] = id.split("_"); return date + SLOTS.indexOf(slot); };
export const expectedSlots = date => (isWeekend(date) ? SLOTS : SLOTS.filter(s => s !== "midi"));

export function validateMeal(raw) {
  const fail = what => { throw new Error("Recette invalide : " + what); };
  if (!raw || typeof raw !== "object") fail("format");
  const text = v => typeof v === "string" && v.trim() !== "";
  const amount = v => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!isDate(raw.date)) fail("date");
  if (!SLOTS.includes(raw.slot)) fail("moment du repas");
  if (!text(raw.title)) fail("titre");
  for (const k of ["minutes", "kcal", "protein"]) if (!amount(raw[k])) fail(k);
  if (!TOLERANCES.includes(raw.tolerance)) fail("tolérance");
  if (!Array.isArray(raw.steps) || !raw.steps.length || !raw.steps.every(text)) fail("étapes");
  const batch = typeof raw.batchOf === "string" && raw.batchOf !== "";
  if (!Array.isArray(raw.ingredients) || (!raw.ingredients.length && !batch)) fail("ingrédients");
  const ingredients = (batch ? [] : raw.ingredients).map(i => {
    if (!text(i?.name) || !amount(i.qty) || !UNITS.includes(i.unit)) fail("ingrédient");
    return { name: i.name.trim(), qty: i.qty, unit: i.unit, aisle: AISLES.includes(i.aisle) ? i.aisle : "Autres" };
  });
  return {
    date: raw.date, slot: raw.slot, title: raw.title.trim(), minutes: raw.minutes, kcal: raw.kcal, protein: raw.protein,
    tolerance: raw.tolerance === "aucune" ? detect(ingredients.map(i => i.name)) : raw.tolerance, ingredients, steps: raw.steps.map(s => s.trim()),
    ...(batch && { batchOf: raw.batchOf }), ...(raw.favorite === true && { favorite: true }),
  };
}

// Les restes contiennent la même chose que le plat d'origine.
export const inherit = meals => meals.map(m => {
  const source = m.batchOf && meals.find(x => mealId(x) === m.batchOf);
  return source && source.tolerance !== "aucune" ? { ...m, tolerance: source.tolerance } : m;
});

export function readMeals(docs) {
  const meals = [];
  let invalid = 0;
  for (const d of docs) try { meals.push(validateMeal(d)); } catch { invalid++; }
  return { meals: inherit(meals), invalid };
}

// Calories d'une journée, CROUS compris du lundi au vendredi.
export const dayKcal = (meals, date, { kcalCrous = 0 } = {}) => meals.filter(m => m.date === date).reduce((sum, m) => sum + m.kcal, isWeekend(date) ? 0 : kcalCrous);

// Les menus arrivent le vendredi avant midi : au-delà de 14 h, une semaine suivante vide est anormale.
export function menusLate(date, time, meals) {
  const monday = mondayOf(date), friday = addDays(monday, 4), next = weekDays(addDays(monday, 7));
  return (date > friday || (date === friday && time >= "14:00")) && !meals.some(m => next.includes(m.date));
}

// Du lundi au vendredi, la tolérance au gluten et au lactose est gardée pour le CROUS, dont le menu est inconnu.
// Le week-end, un seul plat peut en contenir : deux tomberaient le même jour ou deux jours de suite.
export function validateWeek(all, settings, monday) {
  const meals = inherit(all), problems = [], weekend = [];
  const byId = new Map(meals.map(m => [mealId(m), m]));
  for (const date of weekDays(monday)) {
    const day = expectedSlots(date).map(slot => {
      const m = byId.get(`${date}_${slot}`);
      if (!m) problems.push(`${date} : il manque le repas « ${slot} ».`);
      return m;
    }).filter(Boolean);
    const total = day.reduce((sum, m) => sum + m.kcal, isWeekend(date) ? 0 : settings.kcalCrous);
    if (total < settings.kcalMin) problems.push(`${date} : ${total} kcal, sous le minimum de ${settings.kcalMin}.`);
    const tolerated = day.filter(m => m.tolerance !== "aucune");
    if (isWeekend(date)) weekend.push(...tolerated);
    else for (const m of tolerated) problems.push(`${date} : « ${m.title} » contient du ${m.tolerance}, un jour de CROUS.`);
    for (const m of day) if (m.batchOf && !(byId.has(m.batchOf) && order(m.batchOf) < order(mealId(m)) && !byId.get(m.batchOf).batchOf))
      problems.push(`${date} : « ${m.title} » est un plat en double sans repas d'origine avant lui.`);
  }
  const most = settings.toleranceMax > 0 ? 1 : 0;
  if (weekend.length > most) problems.push(`Week-end : ${weekend.length} plat${weekend.length > 1 ? "s" : ""} avec gluten ou lactose, maximum ${most}.`);
  return problems;
}
// Un manque de calories se signale ; le reste interdit d'enregistrer des menus proposés par Claude.
export const isBlocking = problem => !/ kcal, sous le minimum/.test(problem);

// Échange deux repas et renvoie seulement les documents à réécrire.
export function swapMeals(meals, a, b) {
  const other = { [a]: b, [b]: a };
  const changed = [];
  for (const m of meals) {
    const to = other[mealId(m)];
    if (!to && !other[m.batchOf]) continue;
    const next = { ...m };
    if (to) [next.date, next.slot] = to.split("_");
    if (other[m.batchOf]) next.batchOf = other[m.batchOf];
    if (next.batchOf && order(next.batchOf) >= order(mealId(next))) throw new Error("Impossible : tu mangerais les restes avant d'avoir cuisiné le plat.");
    changed.push(next);
  }
  return changed;
}
// Le même échange, en modifications à enregistrer ensemble. Vers un jour sans plat, l'ancienne place est libérée.
export function swapItems(meals, a, b) {
  const changed = swapMeals(meals, a, b), kept = changed.some(m => mealId(m) === a);
  return [...changed.map(({ id, ...data }) => ({ type: "put", path: "meals/" + mealId(data), data })), ...(kept ? [] : [{ type: "remove", path: "meals/" + a }])];
}
