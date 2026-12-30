// Seul accès à Google Agenda et à Claude.
import { parseCourse } from "./courses.js";
import { addDays, isWeekend, mondayOf, weekDays } from "./dates.js";
import { AISLES, expectedSlots, mealId, UNITS, validateMeal, validateWeek } from "./meals.js";

const SERVER = "Google Calendar", REFRESH = 5 * 60e3;
const MESSAGES = {
  needs_reauth: "Reconnecte Google Calendar dans les réglages de Claude.",
  server_not_connected: "Connecte Google Calendar dans les réglages de Claude.",
  approval_required: "Autorise l'app à lire Google Calendar.",
  consent_required: "Autorise l'app à lire Google Calendar.",
};

let calendarId;
async function readWeek(mcp, monday) {
  const call = async (tool, input) => (await mcp.callTool(SERVER, tool, input)).payload ?? {};
  if (!calendarId) {
    const { calendars = [] } = await call("list_calendars", { pageSize: 250 });
    calendarId = calendars.find(c => c.summary === "Cours")?.id;
    if (!calendarId) throw { message: "L'agenda « Cours » n'existe pas encore : installe le script Google." };
  }
  const events = [];
  let pageToken;
  do {
    const page = await call("list_events", {
      calendarId, startTime: `${monday}T00:00:00`, endTime: `${addDays(monday, 7)}T00:00:00`, timeZone: "Europe/Paris",
      orderBy: "startTime", pageSize: 100, ...(pageToken && { pageToken }),
    });
    events.push(...(page.events ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return events.map(parseCourse).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

export function watchCourses(mcp, monday, cb) {
  if (!mcp) {
    cb({ courses: [], readAt: null, error: "Cours indisponibles : Google Calendar n'est pas accessible ici." });
    return Object.assign(() => {}, { refresh() {} });
  }
  let last = { courses: [], readAt: null, error: null }, stopped = false, running = false;
  const load = async () => {
    if (running || document.hidden) return;
    running = true;
    try { last = { courses: await readWeek(mcp, monday), readAt: new Date(), error: null }; }
    catch (e) {
      calendarId = undefined;
      last = { ...last, error: MESSAGES[e.code] ?? (e.code ? "Lecture des cours impossible pour le moment." : e.message) };
    }
    running = false;
    if (!stopped) cb(last);
  };
  load();
  const timer = setInterval(load, REFRESH);
  document.addEventListener("visibilitychange", load);
  return Object.assign(() => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", load);
  }, { refresh: load });
}

const FORMAT = `Réponds uniquement en JSON. Un repas a exactement ces champs :
{"date":"AAAA-MM-JJ","slot":"matin|midi|collation|soir","title":texte,"minutes":nombre,"kcal":nombre,"protein":grammes,"tolerance":"aucune|gluten|lactose","ingredients":[{"name":texte,"qty":nombre,"unit":"${UNITS.join("|")}","aisle":"${AISLES.join("|")}"}],"steps":[texte]}
- "tolerance" vaut "gluten" ou "lactose" dès que le plat en contient, même peu.
- kcal et protein valent pour la portion mangée. Les quantités sont pour une personne, sauf plat en double.
- Même nom d'ingrédient partout, au singulier. Ne liste ni sel, ni poivre, ni eau.
- Étapes courtes et précises, en français.`;

const rules = s => `Critères de la personne :
${s.criteria}

Objectifs : au moins ${s.kcalMin} kcal par jour, cible ${s.kcalTarget}, environ ${s.proteinTarget} g de protéines. Le déjeuner du CROUS en semaine compte pour ${s.kcalCrous} kcal.
Au plus ${s.toleranceMax} plats par semaine avec un peu de gluten ou de lactose, jamais deux le même jour ni deux jours de suite. Shakes du lundi au vendredi : toujours sans gluten ni lactose.
Temps maximum : ${s.minutesWeekday} min en semaine, ${s.minutesWeekend} min le week-end. Budget : ${s.budgetMin} à ${s.budgetMax} € par semaine. Matériel : ${s.equipment.join(", ")}.`;

const brief = m => `${m.date} ${m.slot} : ${m.title} (${m.kcal} kcal, ${m.protein} g, ${m.tolerance})`;

// Renvoie le plat remplacé, et avec lui l'autre repas s'il était cuisiné en double.
export async function replaceMeal(sample, meal, week, settings) {
  const source = week.find(m => mealId(m) === meal.batchOf) ?? meal;
  const copies = week.filter(m => m.batchOf === mealId(source));
  const answer = await sample.json(`${rules(settings)}

Semaine actuelle :
${week.map(brief).join("\n")}

Propose un autre plat, différent de tous ceux-ci, pour remplacer « ${source.title} » (${source.date}, ${source.slot}), avec au moins ${source.kcal} kcal.
${source.slot === "matin" && !isWeekend(source.date) ? "C'est un shake à emporter, sans gluten ni lactose." : ""}
${copies.length ? `Il est cuisiné pour ${copies.length + 1} repas : quantités pour ${copies.length + 1} portions, kcal pour une seule.` : ""}
${FORMAT}
Renvoie un seul repas.`);
  const next = validateMeal({ ...answer, date: source.date, slot: source.slot, batchOf: undefined, favorite: undefined });
  const changed = [next, ...copies.map(c => ({ ...next, date: c.date, slot: c.slot, ingredients: [], batchOf: mealId(source) }))];
  const ids = new Set(changed.map(mealId));
  const after = [...week.filter(m => !ids.has(mealId(m))), ...changed];
  const monday = mondayOf(source.date);
  if (validateWeek(after, settings, monday).length > validateWeek(week, settings, monday).length) throw new Error("critères non respectés");
  return changed;
}

export async function generateWeek(sample, monday, settings, history, onStep = () => {}) {
  const days = weekDays(monday), meals = [];
  for (const [i, part] of [days.slice(0, 3), days.slice(3, 5), days.slice(5)].entries()) {
    onStep(i + 1, 3);
    const wanted = part.flatMap(d => expectedSlots(d).map(s => `${d}_${s}`));
    const answer = await sample.json(`${rules(settings)}

Plats récents à ne pas refaire, sauf favoris (★) :
${history.map(m => (m.favorite ? "★ " : "") + m.title).join("\n") || "aucun"}

Déjà prévu cette semaine :
${meals.map(brief).join("\n") || "rien"}

Compose exactement ces repas (date_moment) : ${wanted.join(", ")}.
Alterne 2 ou 3 shakes différents et réutilise les ingrédients pour limiter le gaspillage.
Un ou deux dîners de la semaine peuvent être cuisinés en double : le premier porte les quantités pour deux portions, le second ajoute "batchOf":"date_moment du premier" et une liste d'ingrédients vide.
${FORMAT}
Renvoie un tableau de repas.`);
    if (!Array.isArray(answer)) throw new Error("réponse inattendue");
    const got = answer.map(validateMeal);
    if (got.map(mealId).sort().join() !== [...wanted].sort().join()) throw new Error("repas manquants");
    meals.push(...got.map(({ favorite, ...m }) => m));
  }
  return meals;
}
