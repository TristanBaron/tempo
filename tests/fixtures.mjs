import { expectedSlots } from "../app/js/meals.js";
import { weekDays } from "../app/js/dates.js";

export const settings = { kcalMin: 2500, kcalTarget: 3000, kcalCrous: 700, toleranceMax: 3 };
const M = "2027-01-04";
export const meal = (date, slot, o = {}) => ({ date, slot, title: slot + date, minutes: 10, kcal: slot === "soir" ? 1050 : 850, protein: 40, tolerance: "aucune",
  ingredients: [{ name: "Riz", qty: 100, unit: "g", aisle: "Épicerie" }], steps: ["Cuire."], ...o });
export const week = () => weekDays(M).flatMap(d => expectedSlots(d).map(s => meal(d, s)));
