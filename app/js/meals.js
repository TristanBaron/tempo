import { addDays, isWeekend, weekDays } from "./dates.js";

export const SLOTS = ["matin", "midi", "collation", "soir"];
export const UNITS = ["g", "ml", "pièce"];
export const AISLES = ["Fruits et légumes", "Viandes et poissons", "Œufs et frais", "Épicerie", "Boissons végétales", "Surgelés", "Autres"];
const TOLERANCES = ["aucune", "gluten", "lactose"];
// Filet de sécurité : repère le gluten et le lactose dans les noms d'ingrédients, même si l'étiquette du plat les oublie.
const GLUTEN = /\b(ble|semoule|couscous|boulgour|orge|seigle|epeautre|kamut|seitan|pates?|spaghettis?|macaronis?|tagliatelles?|penne|nouilles?|vermicelles?|gnocchis?|ravioles?|raviolis?|lasagnes?|pain|baguette|brioche|biscuits?|crackers?|farine|chapelure|panure|tortillas?|wraps?|sauce soja|flocons? d avoine|muesli|granola|bieres?)\b/;
const GLUTEN_FREE = /\b(sans gluten|riz|sarrasin|mais|polenta|pois chiches?|lentilles?|chataignes?|manioc|quinoa|millet|soba|pates? de (curry|sesame|dattes?|fruits?|tomates?|piment))\b/;
const LACTOSE = /\b(lait|beurre|cremes?|yaourts?|yogourts?|skyr|fromages?|petits? suisses?|ricotta|mascarpone|mozzarella|feta|burrata|parmesan|emmental|gruyere|comte|cheddar|camembert|brie|chevre|raclette|reblochon|babeurre|kefir|whey|lactoserum|ghee)\b/;
const LACTOSE_FREE = /\b(sans (lactose|lait)|soja|coco|amandes?|avoine|riz|noisettes?|cajou|cacahuetes?|arachides?|sesame|marrons?|vegeta(l|le|ux|les)|vegan)\b/;
export const plain = text => text.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const detected = ingredients => {
  const names = ingredients.map(i => plain(i.name));
  if (names.some(n => GLUTEN.test(n) && !GLUTEN_FREE.test(n))) return "gluten";
  return names.some(n => LACTOSE.test(n) && !LACTOSE_FREE.test(n)) ? "lactose" : "aucune";
};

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
    tolerance: raw.tolerance === "aucune" ? detected(ingredients) : raw.tolerance, ingredients, steps: raw.steps.map(s => s.trim()),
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

// meals peut contenir les semaines voisines : elles servent à repérer les tolérances de la veille et du lendemain.
export function validateWeek(all, settings, monday) {
  const meals = inherit(all), problems = [];
  const tolerant = date => meals.some(m => m.date === date && m.tolerance !== "aucune");
  const byId = new Map(meals.map(m => [mealId(m), m]));
  let tolerated = 0;
  for (const date of weekDays(monday)) {
    const day = expectedSlots(date).map(slot => {
      const m = byId.get(`${date}_${slot}`);
      if (!m) problems.push(`${date} : il manque le repas « ${slot} ».`);
      return m;
    }).filter(Boolean);
    const total = day.reduce((sum, m) => sum + m.kcal, isWeekend(date) ? 0 : settings.kcalCrous);
    if (total < settings.kcalMin) problems.push(`${date} : ${total} kcal, sous le minimum de ${settings.kcalMin}.`);
    const count = day.filter(m => m.tolerance !== "aucune").length;
    tolerated += count;
    if (count > 1) problems.push(`${date} : plusieurs plats avec gluten ou lactose le même jour.`);
    if (count && (tolerant(addDays(date, -1)) || (date === addDays(monday, 6) && tolerant(addDays(date, 1))))) problems.push(`${date} : gluten ou lactose deux jours de suite.`);
    if (!isWeekend(date) && byId.get(`${date}_matin`)?.tolerance !== "aucune" && byId.has(`${date}_matin`))
      problems.push(`${date} : le shake du matin contient du gluten ou du lactose.`);
    for (const m of day) if (m.batchOf && !(byId.has(m.batchOf) && m.batchOf < mealId(m) && !byId.get(m.batchOf).batchOf))
      problems.push(`${date} : « ${m.title} » est un plat en double sans repas d'origine avant lui.`);
  }
  if (tolerated > settings.toleranceMax) problems.push(`${tolerated} plats avec gluten ou lactose, maximum ${settings.toleranceMax}.`);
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
    if (next.batchOf && next.batchOf >= mealId(next)) throw new Error("Impossible : tu mangerais les restes avant d'avoir cuisiné le plat.");
    changed.push(next);
  }
  return changed;
}
