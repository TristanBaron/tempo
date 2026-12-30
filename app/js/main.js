import { generateWeek, replaceMeal, watchCourses } from "./claude.js";
import { addDays, capital, daysBetween, formatDay, mondayOf, todayParis } from "./dates.js";
import { mealId, readMeals, swapMeals } from "./meals.js";
import { openStore } from "./artifact-store.js";
import { empty, toast } from "./ui/dom.js";
import { icon } from "./ui/icons.js";
import * as meals from "./ui/meals.js";
import * as settings from "./ui/settings.js";
import * as sport from "./ui/sport.js";
import * as tasks from "./ui/tasks.js";
import * as today from "./ui/today.js";
import * as week from "./ui/week.js";

const $ = id => document.getElementById(id);
const screens = { aujourdhui: today, semaine: week, repas: meals, courses: meals, sport, taches: tasks, reglages: settings };
const weekly = ["semaine", "repas", "courses", "sport"];
const HISTORY = 28; // jours de menus gardés sous la main

const weekdayNow = () => daysBetween(mondayOf(todayParis()), todayParis());
// La vue du calendrier est un choix propre à chaque appareil.
const VIEW_KEY = "tempo-vue", views = ["jour", "semaine", "weekend", "tout"];
function savedView() {
  try { const v = localStorage.getItem(VIEW_KEY); if (views.includes(v)) return v; } catch { /* stockage local refusé */ }
  return innerWidth >= 1000 ? "tout" : "jour";
}

const state = {
  view: savedView(), weekday: weekdayNow(),
  today: todayParis(), monday: mondayOf(todayParis()), tab: "aujourdhui", busy: null,
  tasks: [], workouts: [], sessions: [], docs: [], meals: [], invalidMeals: 0, favorites: [], settings: null, weights: [], groceries: [], courses: {},
};
const waiting = new Set(["tasks", "workouts", "sessions", "meals", "settings"]);
let store, mcp, sample, shownTab, problem = null;

for (const el of document.querySelectorAll("[data-icon]")) el.prepend(icon(el.dataset.icon));

function render() {
  const { tab, monday } = state, root = $("screen");
  $("title").textContent = tab === "aujourdhui" ? capital(formatDay(state.today)) : tab === "taches" ? "Tâches" : tab === "reglages" ? "Réglages"
    : `${formatDay(monday, { day: "numeric", month: monday.slice(0, 7) === addDays(monday, 6).slice(0, 7) ? undefined : "short" })} au ${formatDay(addDays(monday, 6), { day: "numeric", month: "long" })}`;
  document.body.classList.toggle("weekly", weekly.includes(tab));
  $("weeknav").hidden = !weekly.includes(tab);
  $("prev").disabled = monday <= addDays(mondayOf(state.today), -HISTORY);
  $("quick").hidden = tab !== "taches" || !store;
  for (const a of document.querySelectorAll("nav a, #gear")) {
    if (a.hash === "#" + (tab === "courses" ? "repas" : tab)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (problem) return root.replaceChildren(empty(problem));
  if (waiting.size) return root.replaceChildren(empty("Chargement…"));
  const focused = root.contains(document.activeElement) ? document.activeElement.id : "";
  const places = tab === shownTab ? [...root.querySelectorAll("[data-row]")].map(e => [e.dataset.row, e.scrollLeft]) : [];
  shownTab = tab;
  screens[tab].render(root, state, actions);
  for (const [row, left] of places) if (left) root.querySelector(`[data-row="${row}"]`)?.scrollTo({ left, behavior: "instant" });
  if (focused) $(focused)?.focus({ preventScroll: true });
}

const actions = {
  async save(write) {
    try { await write(store); return true; }
    catch (e) {
      toast(e.code === "quota_exceeded" ? "Stockage plein : modification non enregistrée." : e.code ? "Modification non enregistrée. Vérifie ta connexion et réessaie." : e.message);
      render();
      return false;
    }
  },
  // Enregistre plusieurs repas ; si l'un échoue, remet les autres comme avant.
  async saveMeals(list) {
    const before = new Map(state.docs.map(d => [d.id, d])), written = [];
    return actions.save(async s => {
      try { for (const m of list) { written.push(m); await writeMeal(s, m); } }
      catch (e) {
        for (const m of written) {
          const old = before.get(mealId(m));
          await (old ? writeMeal(s, old) : s.remove("meals/" + mealId(m))).catch(() => {});
        }
        throw e;
      }
    });
  },
  async swap(meal, to) {
    let changed;
    try {
      if (!same(meal, current(mealId(meal)))) throw new Error("Ce plat a changé sur un autre appareil. Rouvre-le pour le déplacer.");
      changed = swapMeals(state.meals, mealId(meal), to);
    } catch (e) { toast(e.message); return false; }
    return actions.saveMeals(changed);
  },
  // Renvoie true si le plat a été remplacé.
  async replaceMeal(meal) {
    if (state.busy) { toast("Une demande est déjà en cours, attends sa réponse."); return false; }
    state.busy = "Claude cherche…";
    try {
      if (!sample) throw new Error("Claude indisponible");
      const list = state.meals, changed = await replaceMeal(sample, meal, list, state.settings);
      if (changed.some(m => !same(list.find(x => mealId(x) === mealId(m)), current(mealId(m))))) {
        toast("Ce plat a été modifié sur un autre appareil entre-temps, j'ai gardé cette version.");
        return false;
      }
      if (!(await actions.saveMeals(changed))) return false;
      toast(`Nouveau plat : ${changed[0].title}`);
      return true;
    } catch (e) {
      toast(e.code === "rate_limited" ? "Claude est très sollicité. J'ai gardé l'ancien plat, réessaie plus tard." : "Pas de proposition valable cette fois. J'ai gardé l'ancien plat, tu peux réessayer.");
      return false;
    } finally { state.busy = null; render(); }
  },
  async generate(monday) {
    if (state.busy) return;
    const step = (i, total) => { state.busy = `Claude compose tes menus, étape ${i} sur ${total}…`; render(); };
    step(1, 3);
    try {
      if (!sample) throw new Error("Claude indisponible");
      const history = [...new Map([...state.favorites, ...state.meals.filter(m => m.date < monday && m.date >= addDays(monday, -21))].map(m => [m.title, m])).values()];
      const made = await generateWeek(sample, monday, state.settings, history, state.meals, step);
      if (made.some(m => current(mealId(m)))) return toast("Des menus sont arrivés entre-temps, je les ai gardés.");
      await actions.saveMeals(made);
    } catch { toast("Impossible de générer les menus cette fois. Rien n'a été enregistré, réessaie."); }
    finally { state.busy = null; render(); }
  },
  // Change la vue du calendrier ou le jour choisi (0 = lundi).
  show({ view = state.view, weekday = state.weekday }) {
    Object.assign(state, { view, weekday });
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* la vue vaut pour cette visite */ }
    render();
  },
  refreshCourses: () => watchers.forEach(w => w.refresh()),
};
const current = id => state.meals.find(m => mealId(m) === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const writeMeal = (s, { id, ...m }) => s.put("meals/" + mealId(m), m);

const watchers = new Map();
function followCourses() {
  if (mcp === undefined) return;
  const wanted = new Set([mondayOf(state.today), state.monday]);
  for (const [monday, stop] of watchers) if (!wanted.has(monday)) { stop(); watchers.delete(monday); }
  for (const monday of wanted) if (!watchers.has(monday))
    watchers.set(monday, watchCourses(mcp, monday, result => { state.courses[monday] = result; render(); }));
}

let stopMeals;
function followMeals() {
  stopMeals?.();
  stopMeals = follow("meals", list => {
    const { meals, invalid } = readMeals(list);
    Object.assign(state, { docs: list, meals, invalidMeals: invalid });
  }, { where: [["date", ">=", addDays(mondayOf(state.today), -HISTORY)]] });
}
const follow = (name, set, options) => store.watch(name, (list, cached) => {
  set(list);
  if (!options?.extra && (!cached || list.length)) waiting.delete(name);
  if (!waiting.size) { clearTimeout(slow); problem = null; }
  render();
}, { ...options, onError: () => { problem = "Tes données ne sont plus accessibles. Ferme et rouvre l'app."; render(); } });

function go(monday) { state.monday = monday; followCourses(); render(); }
$("prev").onclick = () => go(addDays(state.monday, -7));
$("next").onclick = () => go(addDays(state.monday, 7));
$("now").onclick = () => { state.weekday = weekdayNow(); go(mondayOf(state.today)); };
$("quick").onsubmit = async e => {
  e.preventDefault();
  const title = $("quick-title"), due = $("quick-due"), text = title.value.trim();
  if (!text) return;
  const task = { title: text, due: due.value || null, done: false, createdAt: Date.now() };
  title.value = "";
  if (await actions.save(s => s.create("tasks", task))) due.value = "";
  else if (!title.value) title.value = text;
};

function route() {
  const tab = location.hash.slice(1);
  state.tab = screens[tab] ? tab : "aujourdhui";
  render();
  scrollTo(0, 0);
}
addEventListener("hashchange", route);

setInterval(() => {
  const date = todayParis();
  if (date === state.today) {
    if (["aujourdhui", "semaine"].includes(state.tab) && !document.hidden) render(); // avancement du moment
    return;
  }
  const before = daysBetween(mondayOf(state.today), state.today), wasCurrent = state.monday === mondayOf(state.today);
  state.today = date;
  if (wasCurrent) {
    if (state.weekday === before) state.weekday = weekdayNow();
    state.monday = mondayOf(date);
  }
  if (store) followMeals();
  followCourses();
  render();
}, 30e3);

const slow = setTimeout(() => { problem = "Tes données tardent à répondre. Vérifie ta connexion, l'app continue d'essayer."; render(); }, 10e3);

// Une mise à jour de l'app recharge la page : la tâche en cours de saisie est conservée.
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ title: $("quick-title").value, due: $("quick-due").value }));
hot?.ready?.(saved => { if (saved?.title) { $("quick-title").value = saved.title; $("quick-due").value = saved.due ?? ""; } });

route();
const use = name => (window.claude ? window.claude.use(name).catch(() => null) : Promise.resolve(null));
use("mcp").then(m => { mcp = m; followCourses(); });
use("sample").then(s => { sample = s; });
use("db").then(db => {
  if (!db) { clearTimeout(slow); problem = "Tes données ne sont pas accessibles ici. Ouvre l'app en étant connecté à ton compte Claude."; return render(); }
  store = openStore(db);
  for (const name of ["tasks", "workouts", "sessions", "weights", "groceries"]) follow(name, list => (state[name] = list));
  follow("settings", list => (state.settings = list.find(d => d.id === "meals") ?? null));
  follow("meals", list => (state.favorites = list), { extra: true, where: [["favorite", "==", true]] });
  followMeals();
});
