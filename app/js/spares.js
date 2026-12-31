// Plats de remplacement, préparés chaque vendredi avec les menus.
import { isWeekend } from "./dates.js";
import { dayKcal, mealId, validateMeal } from "./meals.js";

const SHARE = "Mange une portion. Dans l'heure, mets le reste au réfrigérateur si c'est pour demain, sinon au congélateur.";
const REHEAT = ["Si la portion est au congélateur, mets-la au réfrigérateur la veille.", "Réchauffe à feu moyen en remuant, jusqu'à ce que ce soit bien fumant à cœur."];

// La détection est refaite ici : elle a pu s'améliorer depuis la réception.
function safe({ batchOf, ...spare }, date) {
  try { return validateMeal({ ...spare, date }).tolerance === "aucune"; } catch { return false; }
}
export const sparesFor = (meal, spares, today) => spares.filter(s =>
  s.slot === meal.slot && s.expires >= today && (s.slot !== "matin" || s.weekend === isWeekend(meal.date)) && safe(s, meal.date));

// Modifications à enregistrer ensemble. Un plat en double change partout, sauf si l'original est déjà passé.
export function useSpare(meal, { id, title, minutes, kcal, protein, tolerance, ingredients, steps }, meals, today) {
  const dish = { title, minutes, kcal, protein, tolerance, ingredients, steps };
  const source = meal.batchOf ? meals.find(m => mealId(m) === meal.batchOf && m.date >= today) : meal, first = source ?? meal;
  const rests = source ? meals.filter(m => m.batchOf === mealId(source)) : [];
  const put = ({ date, slot }, data) => ({ type: "put", path: "meals/" + mealId({ date, slot }), data: { date, slot, ...data } });
  return [
    put(first, rests.length ? { ...dish, ingredients: ingredients.map(i => ({ ...i, qty: i.qty * (rests.length + 1) })), steps: [...steps, SHARE] } : dish),
    ...rests.map(m => put(m, { ...dish, minutes: 10, ingredients: [], steps: REHEAT, batchOf: mealId(first) })),
    { type: "remove", path: "spares/" + id },
  ];
}

// Journées que ces modifications feraient baisser sous le minimum de calories.
export function lowDays(items, meals, settings) {
  if (!settings) return [];
  const changed = items.filter(i => i.type === "put").map(i => i.data), ids = new Set(changed.map(mealId));
  const next = [...meals.filter(m => !ids.has(mealId(m))), ...changed];
  return [...new Set(changed.map(m => m.date))].sort().map(date => ({ date, kcal: dayKcal(next, date, settings) }))
    .filter(d => d.kcal < settings.kcalMin && d.kcal < dayKcal(meals, d.date, settings));
}
