import { addDays, capital, daysBetween, formatDay, mondayOf, parisParts, todayParis } from "./dates.js";
import { mealId, menusLate, readMeals, swapItems } from "./meals.js";
import { memoryLocal, openLocal } from "./local.js";
import { post } from "./net.js";
import { arrange } from "./planner.js";
import { useSpare } from "./spares.js";
import { httpSend, openStore } from "./store.js";
import { button, checkDate, closeDialog, empty, h, toast } from "./ui/dom.js";
import { icon } from "./ui/icons.js";
import { remember } from "./ui/keep.js";
import { endSession, loginScreen, openLogin } from "./ui/login.js";
import * as meals from "./ui/meals.js";
import * as settings from "./ui/settings.js";
import * as sport from "./ui/sport.js";
import { problemText, statusText } from "./ui/status.js";
import * as tasks from "./ui/tasks.js";
import * as today from "./ui/today.js";
import * as week from "./ui/week.js";

const $ = id => document.getElementById(id);
const screens = { aujourdhui: today, semaine: week, repas: meals, courses: meals, sport, taches: tasks, reglages: settings };
const weekly = ["semaine", "repas", "courses", "sport"];
const HISTORY = 28; // jours de menus gardés sous la main
const FRESH = 10 * 60e3; // Des menus sont en retard seulement si le serveur vient de répondre.

const weekdayNow = () => daysBetween(mondayOf(todayParis()), todayParis());
// La vue du calendrier est un choix propre à chaque appareil.
const VIEW_KEY = "tempo-vue", views = ["jour", "semaine", "weekend", "tout"];
function savedView() {
  try { const v = localStorage.getItem(VIEW_KEY); if (views.includes(v)) return v; } catch { /* stockage local refusé */ }
  return innerWidth >= 1000 ? "tout" : "jour";
}

const SORT_KEY = "tempo-tri";
function savedSort() {
  try { return localStorage.getItem(SORT_KEY) === "cours" ? "cours" : "date"; } catch { return "date"; }
}

const state = {
  view: savedView(), sort: savedSort(), weekday: weekdayNow(),
  today: todayParis(), monday: mondayOf(todayParis()), tab: "aujourdhui",
  tasks: [], workouts: [], sessions: [], docs: [], meals: [], invalidMeals: 0, spares: [], late: false, settings: null, weights: [], groceries: [], courseDocs: [], courseStatus: null,
  offline: true, // faux si le navigateur refuse de garder les données
  planContext: () => ({ courseDocs: state.courseDocs, sessions: state.sessions, today: todayParis(), time: parisParts(new Date()).time }),
};
let store, shownTab, tried = false;

for (const el of document.querySelectorAll("[data-icon]")) el.prepend(icon(el.dataset.icon));

// Rien n'a encore été reçu : ni données ni session connue sur cet appareil.
const unknown = () => !store?.status().lastSync;
function renderStatus() {
  const status = store?.status(), text = status ? statusText(status, tried) : "", line = $("status");
  line.hidden = !status || unknown();
  if (line.textContent === text) return;
  const [ask, rest] = text.split(/(?=, )/);
  line.replaceChildren(...(status?.state === "login" && tried ? [button(ask, () => openLogin(signedIn)), rest ?? ""] : [text]));
}

function menusAreLate() {
  const last = store?.status().lastSync, now = new Date();
  return !!state.settings && !!last && now - last < FRESH && menusLate(state.today, parisParts(now).time, state.docs);
}

// Liste de choix refaite seulement si elle change : le choix en cours est gardé.
function fill(select, options) {
  const chosen = select.value;
  if ([...select.options].map(o => o.text).join("\n") === options.map(([, text]) => text).join("\n")) return;
  select.replaceChildren(...options.map(([value, text]) => h("option", { value }, text)));
  if (options.some(([value]) => value === chosen)) select.value = chosen;
}
fill($("quick-minutes"), tasks.minuteOptions(null, "Durée"));

const look = el => el.innerHTML.replace(/\b[cg]\d+\b/g, ""); // les dessins sont renumérotés à chaque affichage (art.js)
// idle : rien n'a été reçu ni touché, seule l'heure a pu changer.
function render({ idle } = {}) {
  const { tab, monday } = state, root = $("screen");
  state.late = menusAreLate();
  $("title").textContent = tab === "aujourdhui" ? capital(formatDay(state.today)) : tab === "taches" ? "Tâches" : tab === "reglages" ? "Réglages"
    : `${formatDay(monday, { day: "numeric", month: monday.slice(0, 7) === addDays(monday, 6).slice(0, 7) ? undefined : "short" })} au ${formatDay(addDays(monday, 6), { day: "numeric", month: "long" })}`;
  document.body.classList.toggle("weekly", weekly.includes(tab));
  $("weeknav").hidden = !weekly.includes(tab);
  $("prev").disabled = monday <= addDays(mondayOf(state.today), -HISTORY);
  $("quick").hidden = tab !== "taches" || unknown();
  fill($("quick-course"), tasks.courseOptions(state, null, "Cours"));
  const login = unknown() && tried && store.status().state === "login";
  document.body.classList.toggle("signed-out", login);
  renderStatus();
  for (const a of document.querySelectorAll("nav a, #gear")) {
    if (a.hash === "#" + (tab === "courses" ? "repas" : tab)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (login) {
    $("title").textContent = "Tempo";
    if (!$("login")) root.replaceChildren(loginScreen(signedIn)); // La saisie en cours est gardée.
    return;
  }
  if (unknown()) return root.replaceChildren(empty(tried ? problemText(store.status().state, location) : "Chargement…"));
  const next = document.createElement("div"), restore = tab === shownTab && remember(root);
  screens[tab].render(next, state, actions);
  if (idle && look(next) === look(root)) return; // ne pas couper un appui ou un défilement pour rien
  shownTab = tab;
  root.replaceChildren(...next.childNodes);
  if (restore) restore();
}

const actions = {
  async save(write) {
    try { await write(store); sync(); return true; }
    catch (e) {
      toast(e.name === "QuotaExceededError" ? "Stockage plein : modification non enregistrée." : e instanceof DOMException ? "Modification non enregistrée sur cet appareil. Réessaie." : e.message);
      render();
      return false;
    }
  },
  async swap(meal, to) {
    let items;
    try {
      if (!same(meal, current(mealId(meal)))) throw new Error("Ce plat a changé sur un autre appareil. Rouvre-le pour le déplacer.");
      items = swapItems(state.meals, mealId(meal), to);
    } catch (e) { toast(e.message); return false; }
    return actions.save(s => s.batch(items)); // tout est enregistré, ou rien
  },
  // Pose un remplaçant. items : ce qui a été montré avant de confirmer ; rien n'est écrit si la situation a changé depuis.
  async replace(meal, { id }, items) {
    const spare = state.spares.find(s => s.id === id);
    if (!spare) return toast("Ce plat de remplacement a déjà servi sur un autre appareil. Choisis-en un autre."), false;
    if (!same(meal, current(mealId(meal))) || !same(items, useSpare(meal, spare, state.meals, state.today))) return toast("Ce plat a changé sur un autre appareil. Rouvre-le pour le changer."), false;
    return actions.save(s => s.batch(items));
  },
  // Change la vue du calendrier ou le jour choisi (0 = lundi).
  show({ view = state.view, weekday = state.weekday }) {
    Object.assign(state, { view, weekday });
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* la vue vaut pour cette visite */ }
    render();
  },
  sort(sort) {
    state.sort = sort;
    try { localStorage.setItem(SORT_KEY, sort); } catch { /* le tri vaut pour cette visite */ }
    render();
  },
  sync: () => sync(),
  // Demande au serveur de relire l'emploi du temps, puis reçoit le résultat.
  async refreshCourses() {
    toast("Lecture des cours…");
    let done;
    try { done = (await post("/api/courses", {}, { signal: AbortSignal.timeout(30e3) })).ok; }
    catch { return toast("Il faut du réseau pour actualiser les cours."); }
    const status = await sync();
    toast(!done || status.state !== "ok" ? "Cours non actualisés. Réessaie plus tard." : state.courseStatus?.error ? "" : "Cours actualisés.");
  },
  // Rien n'est effacé tant que le serveur n'a pas fermé la session.
  async signOut(everywhere) {
    const problem = await endSession(everywhere);
    if (problem) return toast(problem);
    closeDialog();
    await store.clear();
    render();
  },
};
const current = id => state.meals.find(m => mealId(m) === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let stopMeals;
function followMeals() {
  stopMeals?.();
  stopMeals = follow("meals", list => {
    const { meals, invalid } = readMeals(list);
    Object.assign(state, { docs: list, meals, invalidMeals: invalid });
  }, { where: [["date", ">=", addDays(mondayOf(state.today), -HISTORY)]] });
}
// Une synchronisation touche souvent plusieurs collections : un seul affichage suffit.
let planned = false;
function later() {
  if (planned) return;
  planned = true;
  queueMicrotask(() => { planned = false; render(); });
}
const follow = (name, set, options) => store.watch(name, list => { set(list); later(); }, options);

// L'état change à chaque synchronisation : ne redessiner que sa ligne, pour ne pas retirer un bouton sous le doigt.
function showStatus() {
  if (unknown() || state.late !== menusAreLate()) later(); else renderStatus();
}

async function sync() {
  if (!store) return;
  const status = await store.sync();
  if (!tried) { tried = true; showStatus(); }
  return status.state === "ok" && !status.pending && await replan() ? store.sync() : status;
}
// Un cours ajouté ou un créneau manqué : le travail prévu est replacé. Seulement avec des données à jour,
// pour que deux appareils ne se contredisent pas.
async function replan() {
  const moves = arrange(state.tasks, state.planContext()), count = Object.values(moves).reduce((n, parts) => n + Object.keys(parts).length, 0);
  if (!count) return false;
  try { await store.batch(Object.entries(moves).map(([id, parts]) => ({ type: "patch", path: "tasks/" + id, data: { parts } }))); }
  catch { return false; } // nouvel essai à la prochaine synchronisation
  toast(`${count} créneau${count > 1 ? "x" : ""} de travail replacé${count > 1 ? "s" : ""} dans ton emploi du temps.`);
  return true;
}
// Après une connexion : demande au navigateur de ne pas effacer les données de lui-même.
async function signedIn() {
  const status = await sync();
  if (status.state === "ok") navigator.storage?.persist?.().catch(() => {});
  return status;
}

// Ouverture sans réseau. Absent sans https, l'app marche alors seulement en ligne.
const worker = navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(e => console.warn("Ouverture hors ligne indisponible :", e.name));

addEventListener("online", sync);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  tick(); // sans attendre le réseau
  sync();
  // Une app installée reste souvent ouverte des jours : c'est ici qu'elle cherche une nouvelle version.
  worker?.then(w => w?.update()).catch(() => {});
});

function go(monday) { state.monday = monday; render(); }
$("prev").onclick = () => go(addDays(state.monday, -7));
$("next").onclick = () => go(addDays(state.monday, 7));
$("now").onclick = () => { state.weekday = weekdayNow(); go(mondayOf(state.today)); };
$("quick").onsubmit = async e => {
  e.preventDefault();
  const title = $("quick-title"), due = $("quick-due"), course = $("quick-course"), minutes = $("quick-minutes"), text = title.value.trim();
  if (!text || !checkDate(due.value)) return;
  const values = { title: text, due: due.value, course: course.value, minutes: minutes.value };
  title.value = "";
  if (await tasks.createTask(state, actions, values)) due.value = course.value = minutes.value = "";
  else if (!title.value) title.value = text;
};

function route() {
  const tab = location.hash.slice(1);
  state.tab = screens[tab] ? tab : "aujourdhui";
  // L'accueil parle d'aujourd'hui : ses liens ouvrent la semaine en cours.
  if (state.tab === "aujourdhui") Object.assign(state, { monday: mondayOf(state.today), weekday: weekdayNow() });
  render();
  scrollTo(0, 0);
}
addEventListener("hashchange", route);

// Le moment et le jour avancent pendant que l'app est affichée, et dès qu'elle est rouverte.
function tick() {
  const date = todayParis();
  if (date === state.today) {
    if (["aujourdhui", "semaine"].includes(state.tab)) render({ idle: true }); // avancement du moment
    return;
  }
  const before = daysBetween(mondayOf(state.today), state.today), wasCurrent = state.monday === mondayOf(state.today);
  state.today = date;
  if (wasCurrent) {
    if (state.weekday === before) state.weekday = weekdayNow();
    state.monday = mondayOf(date);
  }
  if (store) followMeals();
  render();
}
setInterval(() => {
  if (document.hidden) return;
  tick();
  sync();
}, 30e3);

route();
const local = await openLocal().catch(e => {
  console.warn("Stockage local refusé :", e.name);
  state.offline = false;
  toast("Hors ligne indisponible sur ce navigateur.");
  return memoryLocal();
});
store = await openStore(local, {
  send: httpSend(),
  onStatus: showStatus,
  onRefused: () => toast("Modification refusée par le serveur, j'ai remis la version précédente."),
});
for (const name of ["tasks", "workouts", "sessions", "weights", "groceries", "spares"]) follow(name, list => (state[name] = list));
follow("settings", list => (state.settings = list.find(d => d.id === "meals") ?? null));
follow("courses", list => (state.courseDocs = list));
follow("status", list => (state.courseStatus = list.find(d => d.id === "courses") ?? null));
followMeals();
sync();
