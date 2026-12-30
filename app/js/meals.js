import { addDays, isWeekend, weekDays } from "./dates.js";

export const SLOTS = ["matin", "midi", "collation", "soir"];
export const UNITS = ["g", "ml", "pièce"];
export const AISLES = ["Fruits et légumes", "Viandes et poissons", "Œufs et frais", "Épicerie", "Boissons végétales", "Surgelés", "Autres"];
const TOLERANCES = ["aucune", "gluten", "lactose"];
const DATE = /^\d{4}-\d\d-\d\d$/;

export const mealId = m => `${m.date}_${m.slot}`;
export const expectedSlots = date => (isWeekend(date) ? SLOTS : SLOTS.filter(s => s !== "midi"));

export function validateMeal(raw) {
  const fail = what => { throw new Error("Recette invalide : " + what); };
  if (!raw || typeof raw !== "object") fail("format");
  const text = v => typeof v === "string" && v.trim() !== "";
  const amount = v => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!DATE.test(raw.date)) fail("date");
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
    tolerance: raw.tolerance, ingredients, steps: raw.steps.map(s => s.trim()),
    ...(batch && { batchOf: raw.batchOf }), ...(raw.favorite === true && { favorite: true }),
  };
}

export function validateWeek(meals, settings, monday) {
  const problems = [];
  const byId = new Map(meals.map(m => [mealId(m), m]));
  const tolerated = new Map();
  for (const date of weekDays(monday)) {
    const day = expectedSlots(date).map(slot => {
      const m = byId.get(`${date}_${slot}`);
      if (!m) problems.push(`${date} : il manque le repas « ${slot} ».`);
      return m;
    }).filter(Boolean);
    const total = day.reduce((sum, m) => sum + m.kcal, isWeekend(date) ? 0 : settings.kcalCrous);
    if (total < settings.kcalMin) problems.push(`${date} : ${total} kcal, sous le minimum de ${settings.kcalMin}.`);
    const count = day.filter(m => m.tolerance !== "aucune").length;
    if (count) tolerated.set(date, count);
    if (count > 1) problems.push(`${date} : plusieurs plats avec gluten ou lactose le même jour.`);
    if (tolerated.has(addDays(date, -1)) && count) problems.push(`${date} : gluten ou lactose deux jours de suite.`);
    if (!isWeekend(date) && byId.get(`${date}_matin`)?.tolerance !== "aucune" && byId.has(`${date}_matin`))
      problems.push(`${date} : le shake du matin contient du gluten ou du lactose.`);
    for (const m of day) if (m.batchOf && !(byId.has(m.batchOf) && m.batchOf < mealId(m) && !byId.get(m.batchOf).batchOf))
      problems.push(`${date} : « ${m.title} » est un plat en double sans repas d'origine avant lui.`);
  }
  const count = [...tolerated.values()].reduce((a, b) => a + b, 0);
  if (count > settings.toleranceMax) problems.push(`${count} plats avec gluten ou lactose, maximum ${settings.toleranceMax}.`);
  return problems;
}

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
    if (next.batchOf && next.batchOf >= mealId(next)) throw new Error("Impossible : tu mangerais les restes avant d'avoir cuisiné le plat.");
    changed.push(next);
  }
  return changed;
}
