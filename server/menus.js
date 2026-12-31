// Menus de la semaine : dossier donné à la tâche du vendredi, contrôle et enregistrement de ce qu'elle envoie.
import { createHash } from "node:crypto";
import { plain } from "../app/js/allergens.js";
import { addDays, mondayOf, todayParis, weekDays } from "../app/js/dates.js";
import { expectedSlots, mealId, readMeals, validateMeal, validateWeek } from "../app/js/meals.js";
import { isObject } from "../app/js/ops.js";
import { sessionsOn } from "../app/js/sport.js";
import { HttpError } from "./http.js";

const HISTORY = 21, KEPT = 28; // En jours.
const MAX_MEAL = 32 * 1024; // La moitié de ce que l'app peut ensuite renvoyer pour un plat.
const NEEDED = ["kcalMin", "kcalTarget", "kcalCrous", "minutesWeekday"];
// Remplaçants attendus. Le matin de semaine est un shake, celui du week-end un petit-déjeuner.
const SPARES = { soir: 2, collation: 1, "matin de semaine": 1, "matin de week-end": 1, "midi de week-end": 1 };

const kindOf = s => (s.slot === "matin" ? `matin de ${s.weekend ? "week-end" : "semaine"}` : s.slot === "midi" ? "midi de week-end" : s.slot);
const slotsOf = monday => weekDays(monday).flatMap(date => expectedSlots(date).map(slot => mealId({ date, slot })));

export function createMenus({ db, now = () => new Date() }) {
  const thisMonday = () => mondayOf(todayParis(now()));

  // Sans ces nombres, les calories et les durées passeraient sans contrôle.
  function readSettings() {
    const settings = db.get("settings/meals");
    if (!settings) throw new HttpError(409, "Critères des repas absents : remplis-les dans les réglages de Tempo.");
    if (!NEEDED.every(name => Number.isFinite(settings[name]))) throw new HttpError(409, "Critères des repas incomplets : complète-les dans les réglages de Tempo.");
    return settings;
  }
  // Un repas illisible compte aussi : il ne doit pas être écrasé.
  function checkEmpty(monday) {
    const days = weekDays(monday);
    if (db.list("meals").some(m => days.includes(m.id.slice(0, 10)))) throw new HttpError(409, "Cette semaine a déjà des repas. Rien n'a été changé.");
  }

  function checkMeals(list, settings, monday) {
    if (!Array.isArray(list)) return { meals: [], problems: ["Le champ meals doit être une liste de repas."] };
    const meals = new Map(), problems = [], expected = slotsOf(monday);
    list.forEach((raw, i) => {
      const id = typeof raw?.date === "string" && typeof raw.slot === "string" ? mealId(raw).slice(0, 40) : `Repas ${i + 1}`;
      try {
        const { favorite, ...meal } = validateMeal(raw);
        if (!expected.includes(id)) problems.push(`${id} : ce repas n'est pas prévu.`);
        else if (meals.has(id)) problems.push(`${id} : ce repas est donné deux fois.`);
        else if (tooLong(meal)) problems.push(`${id} : texte trop long.`);
        meals.set(id, meal);
      } catch (e) { problems.push(`${id} : ${e.message}`); }
    });
    return { meals: [...meals.values()], problems: [...problems, ...validateWeek([...meals.values()], settings, monday)] };
  }

  function checkSpares(list, settings, monday) {
    if (!Array.isArray(list)) return { spares: [], problems: ["Le champ spares doit être une liste de remplaçants."] };
    const spares = [], problems = [], counts = {};
    list.forEach((raw, i) => {
      const name = `Remplaçant ${i + 1}`;
      try {
        const { date, favorite, ...meal } = validateMeal({ ...raw, date: monday, batchOf: undefined });
        const spare = { ...meal, weekend: meal.slot === "midi" || (meal.slot === "matin" && raw.weekend === true) };
        counts[kindOf(spare)] = (counts[kindOf(spare)] ?? 0) + 1;
        if (spare.tolerance !== "aucune") problems.push(`${name} : « ${spare.title} » contient du ${spare.tolerance}, interdit pour un remplaçant.`);
        if (spare.slot === "soir" && spare.minutes > settings.minutesWeekday) problems.push(`${name} : « ${spare.title} » demande ${spare.minutes} min, maximum ${settings.minutesWeekday}.`);
        if (tooLong(spare)) problems.push(`${name} : texte trop long.`);
        spares.push(spare);
      } catch (e) { problems.push(`${name} : ${e.message}`); }
    });
    if (list.length !== 6 || Object.entries(SPARES).some(([kind, n]) => counts[kind] !== n))
      problems.push(`Remplaçants : il en faut exactement ${Object.entries(SPARES).map(([kind, n]) => `${n} ${kind}`).join(", ")}.`);
    return { spares, problems };
  }

  return {
    // Tout ce qu'il faut pour composer, et rien d'autre : ni tâches, ni pesées, ni cours.
    read(week) {
      if (!["suivante", "courante"].includes(week)) throw new HttpError(400, "Semaine inconnue : suivante ou courante.");
      const monday = addDays(thisMonday(), week === "suivante" ? 7 : 0), settings = readSettings();
      checkEmpty(monday);
      const { meals } = readMeals(db.list("meals")), byId = new Map(meals.map(m => [mealId(m), m])), sessions = db.list("sessions");
      const favorites = meals.filter(m => m.favorite).map(m => (m.batchOf ? byId.get(m.batchOf) : m)).filter(Boolean);
      return {
        monday, expected: slotsOf(monday), settings,
        sessions: weekDays(monday).flatMap(date => sessionsOn(sessions, date).map(({ time, name, minutes }) => ({ date, time, name, minutes }))),
        history: meals.filter(m => m.date >= addDays(monday, -HISTORY) && m.date < monday).map(({ date, slot, title }) => ({ date, slot, title })),
        favorites: [...new Map(favorites.map(m => [plain(m.title), m])).values()],
      };
    },
    // true : enregistré ; false : ce même envoi l'était déjà (sa réponse s'était perdue).
    receive(body) {
      const { monday, meals: rawMeals, spares: rawSpares } = isObject(body) ? body : {};
      const id = "menus-" + createHash("sha256").update(JSON.stringify([monday, rawMeals, rawSpares])).digest("hex").slice(0, 48);
      return db.once(id, () => {
        const settings = readSettings(), current = thisMonday(), today = todayParis(now());
        if (![current, addDays(current, 7)].includes(monday)) throw refuse([`Le champ monday doit être ${current} ou ${addDays(current, 7)}.`]);
        checkEmpty(monday);
        const { meals, problems } = checkMeals(rawMeals, settings, monday), { spares, problems: others } = checkSpares(rawSpares, settings, monday);
        if (problems.length || others.length) throw refuse([...problems, ...others]);
        const expires = addDays(today, KEPT);
        return [
          ...db.list("spares").filter(s => !(s.expires >= today)).map(s => ({ type: "remove", path: "spares/" + s.id })),
          ...meals.map(data => ({ type: "put", path: "meals/" + mealId(data), data })),
          ...spares.map((s, i) => ({ type: "put", path: `spares/${monday}_${i + 1}`, data: { ...s, expires } })),
        ];
      });
    },
  };
}
const tooLong = data => Buffer.byteLength(JSON.stringify(data)) > MAX_MEAL;
const refuse = problems => new HttpError(422, "Menus refusés.", { problems });
