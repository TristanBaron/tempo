// Écrans dans un vrai navigateur, avec un vrai serveur. BROWSERS=chromium,webkit pour choisir ; un argument filtre par nom.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import * as playwright from "playwright";
import { parseCourse } from "../app/js/courses.js";
import { mealId } from "../app/js/meals.js";
import { settings as numbers, week, meal, spare } from "./fixtures.mjs";
import { limited, startServer } from "./harness.mjs";

const NOW = "2027-01-05T07:00:00Z", PASSWORD = "un mot de passe d'essai";
const settings = { ...numbers, criteria: "Critères de test", proteinTarget: 100, minutesWeekday: 25, minutesWeekend: 40, budgetMin: 40, budgetMax: 70, equipment: ["four"] };
const event = (id, o = {}) => ({ id, summary: "TD - GI2 INFO Anglais GP1 bis", location: "Salle B204 BAT.A", description: "LEROY Camille",
  start: { dateTime: "2027-01-05T10:00:00Z" }, end: { dateTime: "2027-01-05T11:00:00Z" }, ...o });
const weekDocs = (w = week()) => Object.fromEntries(w.map(m => ["meals/" + mealId(m), m]));

const courseDocs = events => ({ "courses/2027-01-04": { courses: events.map(parseCourse) }, "status/courses": { readAt: "2027-01-05T06:55:00Z", error: null } });

let failed = 0;
const queue = [];
const test = (...args) => queue.push(args);
// login : false pour arriver sans session. install : horloge pilotée par le test. before : préparation de la page. touch : écran tactile.
async function run(kind, name, { db: docs = {}, events = [], hash = "", now = NOW, width = 390, login = true, password, install = false, before, courses, touch = false } = {}, fn) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  const at = new Date(now), server = await startServer({ docs: { ...courseDocs(events), ...docs }, now: () => at, password, courses: courses && { refresh: () => courses(server.db) } });
  const ctx = await browsers[kind].newContext({ viewport: { width, height: 800 }, hasTouch: touch, serviceWorkers: "block" });
  if (login) await ctx.addCookies([server.cookie]);
  await ctx.route(u => !u.href.startsWith(server.url), r => r.abort());
  const errors = [];
  const open = async () => {
    const page = await ctx.newPage(); page.setDefaultTimeout(5000);
    page.on("pageerror", e => errors.push(e.message)); page.on("console", m => /Content.Security|Error:/.test(m.text()) && errors.push(m.text()));
    if (install) await page.clock.install({ time: at }); else await page.clock.setFixedTime(at);
    if (before) await page.addInitScript(before);
    await page.goto(server.url + "/" + hash);
    return page;
  };
  try {
    const page = await open(), main = page.locator("main"), dialog = page.locator("dialog[open]"), state = page.locator("#status");
    const btn = (n, scope = page) => scope.getByRole("button", { name: n }).first();
    // Ce que contient le serveur, une fois les modifications de la page parties.
    const data = async () => { await until(async () => /^(À jour|Hors ligne|Reconnecte)/.test(await state.innerText()), "modifications envoyées"); return Object.fromEntries(server.db.raw.prepare("SELECT path, data FROM docs WHERE data IS NOT NULL").all().map(d => [d.path, JSON.parse(d.data)])); };
    const refresh = (p = page) => p.evaluate(() => dispatchEvent(new Event("online")));
    // Écriture faite par un autre appareil.
    const other = async (path, doc) => { server.db.write([{ type: "put", path, data: doc }]); await refresh(); };
    await limited(kind, () => fn({ page, main, dialog, btn, data, state, other, refresh, open, ctx, server, kind }));
    assert.deepEqual(errors, []); console.log("ok  ", kind, name);
  } catch (e) { failed++; console.log("FAIL", kind, name, "\n    ", String(e.message).split("\n").slice(0, 6).join("\n     ")); }
  await limited(kind, () => ctx.close()); server.close();
}
const see = (loc, text) => loc.getByText(text).first().waitFor();
// Visible pour de vrai : rien ne recouvre le message.
const told = async (page, text) => {
  const toast = page.locator("#toast"); await see(toast, text);
  assert.ok(await toast.evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), `message recouvert : ${text}`);
};
const btnCancel = t => t.btn("Annuler", t.dialog).click();
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error("Attendu : " + what); };
const w1 = { "workouts/w": { name: "Haut du corps", minutes: 60, content: "Pompes" } };
const s1 = o => ({ "sessions/s": { workoutId: "w", name: "Haut du corps", date: "2027-01-05", time: "11:30", minutes: 60, weekly: false, doneDates: [], skippedDates: [], ...o } });

test("tâche ajoutée, cochée et retrouvée après rechargement", { hash: "#taches" }, async ({ page, main, data }) => {
  await page.getByLabel("Nouvelle tâche").fill("Rendre le TP <b>"); await page.keyboard.press("Enter");
  await see(main, "Rendre le TP <b>");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "");
  await main.getByRole("checkbox", { name: "Rendre le TP" }).check();
  await until(async () => Object.values(await data()).some(d => d.title === "Rendre le TP <b>" && d.done), "tâche faite");
  await page.reload(); await see(main, "Faites");
  assert.equal(await main.getByRole("checkbox", { name: "Rendre le TP" }).isChecked(), true);
});
test("tâche en retard signalée aujourd'hui", { db: { "tasks/a": { title: "Dossier", due: "2027-01-02", done: false, createdAt: 1 } } }, async ({ main }) => {
  await see(main, "Dossier"); await see(main, /En retard/);
});
test("saisie en cours conservée quand un autre appareil écrit", { hash: "#taches" }, async ({ page, main, other, data }) => {
  await data(); await page.getByLabel("Nouvelle tâche").pressSequentially("Ache");
  await other("tasks/z", { title: "Depuis le PC", due: null, done: false, createdAt: 2 });
  await see(main, "Depuis le PC"); await page.keyboard.type("ter");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "Acheter");
});
test("séance créée puis déplacée au jeudi", { hash: "#sport", db: { ...w1, ...s1() } }, async ({ main, dialog, btn, data }) => {
  await btn("Haut du corps, mardi 5 janvier", main).click(); await btn("Déplacer", dialog).click();
  await dialog.getByLabel("Jour").fill("2027-01-07"); await btn("Enregistrer", dialog).click();
  await btn("Haut du corps, jeudi 7 janvier", main).waitFor();
  assert.equal(await main.getByRole("button", { name: "Haut du corps, mardi" }).count(), 0);
  assert.equal((await data())["sessions/s"].date, "2027-01-07");
});
test("une seule séance hebdomadaire déplacée", { hash: "#sport", db: { ...w1, ...s1({ weekly: true }) } }, async ({ main, dialog, btn, data }) => {
  await btn("Haut du corps, mardi 5 janvier", main).click(); await btn("Déplacer", dialog).click();
  await dialog.getByLabel("Jour").fill("2027-01-07"); await btn("Enregistrer", dialog).click();
  await btn("Haut du corps, jeudi 7 janvier", main).waitFor();
  const d = await data(); assert.deepEqual(d["sessions/s"].skippedDates, ["2027-01-05"]);
  await btn("Semaine suivante").click(); await btn("Haut du corps, mardi 12 janvier", main).waitFor();
});
test("nouvelle séance type puis placement", { hash: "#sport" }, async ({ main, dialog, btn }) => {
  await btn("Nouvelle séance type", main).click(); await dialog.getByLabel("Nom").fill("Course"); await dialog.getByLabel("Durée").fill("40"); await btn("Enregistrer", dialog).click();
  await see(main, "Course"); await btn("Planifier", main).click();
  await dialog.getByLabel("Jour").fill("2027-01-06"); await dialog.getByLabel("Heure").fill("18:00"); await btn("Enregistrer", dialog).click();
  await btn("Course, mercredi 6 janvier", main).waitFor();
});
test("cours affichés, chevauchement signalé", { db: { ...w1, ...s1() }, events: [event("a"), event("b", { summary: "CM - GI2 INFO Réseaux", start: { dateTime: "2027-01-05T13:00:00Z" }, end: { dateTime: "2027-01-05T14:00:00Z" } })] }, async ({ main }) => {
  for (const t of ["Anglais", "TD", /11:00/, /B204 BAT.A/, /LEROY Camille/, "Réseaux", /Chevauche.*Anglais/]) await see(main, t);
});
test("agenda en erreur : le reste fonctionne", { db: { "tasks/a": { title: "Dossier", due: "2027-01-05", done: false, createdAt: 1 }, "status/courses": { readAt: "2027-01-04T18:30:00Z", error: "Calendrier illisible." } }, events: [event("a")] }, async ({ main }) => {
  await see(main, "Dossier"); await see(main, "Anglais"); await see(main, "Calendrier illisible. Dernière lecture hier à 19:30.");
});
test("cours jamais reçus : le reste fonctionne", { db: { "tasks/a": { title: "Dossier", due: "2027-01-05", done: false, createdAt: 1 }, "status/courses": { readAt: null, error: null } } }, async ({ main }) => {
  await see(main, "Dossier"); await see(main, "Les cours ne sont pas encore arrivés sur le serveur.");
});
test("semaine : navigation et contenu", { hash: "#semaine", db: { ...weekDocs(), "settings/meals": settings }, events: [event("a")] }, async ({ page, main, btn }) => {
  await see(main, "Anglais"); await see(main, "soir2027-01-05"); assert.equal(await main.getByText("soir2027-01-06").count(), 0);
  await btn(/mercredi 6 janvier/, main).click(); await see(main, "soir2027-01-06"); assert.equal(await main.getByText("Anglais").count(), 0);
  await btn("Semaine suivante").click(); await see(page.locator("h1"), /11 au 17 janvier/); assert.equal(await btn(/mercredi 13 janvier/, main).getAttribute("aria-current"), "date");
  await btn("Cette semaine").click(); await see(main, "Anglais");
});
test("semaine : vues jour, 5 jours, week-end et 7 jours, choix retenu", { hash: "#semaine", db: { ...weekDocs(), "settings/meals": settings }, events: [event("a")] }, async ({ page, main, btn }) => {
  const cols = main.locator(".column"); await see(main, "Anglais"); assert.equal(await cols.count(), 1);
  for (const [name, n] of [["5 jours", 5], ["Week-end", 2], ["7 jours", 7]]) { await btn(name, main).click(); await until(async () => (await cols.count()) === n, `${n} colonnes`); assert.equal(await btn(name, main).getAttribute("aria-pressed"), "true"); }
  await page.reload(); await until(async () => (await cols.count()) === 7, "7 jours après rechargement");
  await btn(/samedi 9 janvier/, main).click(); await see(main, "soir2027-01-09"); assert.equal(await cols.count(), 1);
});
test("semaine : position et hauteur selon l'horaire, ligne de l'heure actuelle", { hash: "#semaine", db: { ...w1, ...s1({ time: "10:30" }) }, events: [event("a", { end: { dateTime: "2027-01-05T12:00:00Z" } })] }, async ({ main, btn }) => {
  const course = await btn(/Anglais/, main).boundingBox(), sport = await btn(/Haut du corps/, main).boundingBox(), now = await main.locator(".now-line").boundingBox();
  assert.ok(Math.abs(course.height / sport.height - 2) < .15, "2 h = 2 × 1 h"); assert.ok(sport.y < course.y && now.y < sport.y); assert.ok(sport.x + sport.width <= course.x + 1 || course.x + course.width <= sport.x + 1, "côte à côte");
});
test("semaine : détail d'un cours et tâches du jour", { hash: "#semaine", db: { "tasks/a": { title: "Dossier", due: "2027-01-05", done: false, createdAt: 1 } }, events: [event("a")] }, async ({ main, dialog, btn }) => {
  await see(main, "Dossier"); await btn(/Anglais/, main).click(); await see(dialog, /B204/); await see(dialog, /LEROY/); await see(dialog, /11:00 – 12:00/); await btn("Fermer", dialog).click();
  await btn("7 jours", main).click(); await btn(/1 tâche/, main).click(); await see(main, "Dossier");
});
test("recette consultable", { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ main, dialog, btn }) => {
  await btn(/soir2027-01-05/, main).click(); for (const t of ["Riz", "100 g", "Cuire.", /1.050 kcal/, /40 g de protéines/]) await see(dialog, t);
});
test("repas échangés", { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ main, dialog, btn, data }) => {
  await btn(/soir2027-01-05/, main).click(); await dialog.getByLabel("Déplacer vers").selectOption("2027-01-07");
  await until(async () => (await data())["meals/2027-01-07_soir"].title === "soir2027-01-05", "échange");
  assert.equal((await data())["meals/2027-01-05_soir"].title, "soir2027-01-07");
});
test("quantité augmentée après achat : à racheter", { hash: "#courses", db: { ...weekDocs(), "settings/meals": settings, "groceries/2027-01-04": { checked: { "riz-g": 1000 } } } }, async ({ main }) => {
  await see(main, /déjà 1 kg/); assert.equal(await main.getByRole("checkbox", { name: /Riz/ }).isChecked(), false);
});
test("critères modifiés et conservés", { hash: "#reglages", db: { "settings/meals": settings } }, async ({ page, main, dialog, btn, data }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Mes critères").fill("Sans poisson"); await dialog.getByLabel("Minimum par jour").fill("2600"); await btn("Enregistrer", dialog).click();
  await see(main, "Sans poisson"); await data(); await page.reload(); await see(main, "Sans poisson"); await see(main, /2.600/);
});
test("calories ajustées seulement après accord", { hash: "#reglages", db: { "settings/meals": settings, "weights/2026-12-22": { kg: 70 }, "weights/2027-01-05": { kg: 70 } } }, async ({ main, btn, data }) => {
  await btn(/200 kcal/, main).waitFor(); assert.equal((await data())["settings/meals"].kcalTarget, 3000);
  await btn(/200 kcal/, main).click(); await until(async () => (await data())["settings/meals"].kcalTarget === 3200, "3200");
  await until(async () => (await main.getByRole("button", { name: /200 kcal/ }).count()) === 0, "proposition retirée");
});
test("poids enregistré avec une virgule", { hash: "#reglages", db: { "settings/meals": settings } }, async ({ main, dialog, btn, data }) => {
  await btn("Noter mon poids", main).click(); await dialog.getByLabel("Poids").fill("70,4"); await btn("Enregistrer", dialog).click();
  await until(async () => (await data())["weights/2027-01-05"]?.kg === 70.4, "poids");
});
const db0 = { ...weekDocs(), "settings/meals": settings };
const message = page => page.locator("[role=status]");
test("plat changé sur le PC pendant que la recette est ouverte", { hash: "#repas", db: db0 }, async ({ main, dialog, btn, data, other, state }) => {
  await btn(/soir2027-01-05/, main).click(); await other("meals/2027-01-07_soir", meal("2027-01-07", "soir", { title: "Plat du PC" })); await see(main, "Plat du PC");
  await dialog.getByLabel("Déplacer vers").selectOption("2027-01-07"); await until(async () => (await data())["meals/2027-01-05_soir"].title === "Plat du PC", "plat du PC conservé");
});
test("repas illisible : la journée s'affiche quand même", { db: { ...db0, "meals/2027-01-05_soir": { date: "2027-01-05", slot: "soir", title: "Cassé" }, "tasks/a": { title: "Dossier", due: "2027-01-05", done: false, createdAt: 1 } } }, async ({ page, main }) => {
  await see(main, "Dossier"); await see(main, "matin2027-01-05"); await page.evaluate(() => (location.hash = "repas")); await see(main, /illisible/);
});
test("séance cochée sur un autre appareil pendant que la fenêtre est ouverte", { hash: "#sport", db: { ...w1, ...s1({ weekly: true }) } }, async ({ main, dialog, btn, data, other, state }) => {
  await btn("Haut du corps, mardi 5 janvier", main).click(); await other("sessions/s", { ...(await data())["sessions/s"], doneDates: ["2027-01-12"] }); await data();
  await btn("Marquer faite", dialog).click(); await until(async () => (await data())["sessions/s"].doneDates.length === 2, "deux séances faites");
});
test("série déplacée : fin et annulations conservées", { hash: "#sport", db: { ...w1, ...s1({ weekly: true, until: "2027-02-02", skippedDates: ["2027-01-19"] }) } }, async ({ main, dialog, btn, data }) => {
  await btn("Semaine suivante").click(); await btn("Haut du corps, mardi 12 janvier", main).click(); await btn("Déplacer", dialog).click(); await dialog.getByLabel("Jour").fill("2027-01-13"); await dialog.getByLabel(/toutes les suivantes/).check(); await btn("Enregistrer", dialog).click();
  await btn("Haut du corps, mercredi 13 janvier", main).waitFor(); const made = Object.entries(await data()).find(([k]) => k.startsWith("sessions/") && k !== "sessions/s")[1];
  assert.deepEqual([made.until, made.skippedDates], ["2027-02-03", ["2027-01-20"]]);
});
const real = JSON.parse(await readFile(new URL("./menus.json", import.meta.url)));
const full = { ...weekDocs(real), "settings/meals": settings, ...w1, ...s1(),
  "tasks/a": { title: "Rendre le compte rendu de programmation C sur Moodle", due: "2027-01-05", done: false, createdAt: 1 }, "tasks/b": { title: "Laver le linge", due: null, done: false, createdAt: 2 } };
await mkdir("tests/captures", { recursive: true });
test("accueil : cours en cours mis en avant avec son avancement", { db: db0, events: [event("a", { start: { dateTime: "2027-01-05T06:00:00Z" }, end: { dateTime: "2027-01-05T08:00:00Z" } })] }, async ({ page, main }) => {
  const hero = main.locator(".hero"); await see(hero, "Anglais"); await see(hero, /En cours jusqu'à 09:00/);
  assert.equal(await main.getByRole("progressbar").first().getAttribute("aria-valuenow"), "50");
});
test("défilement d'une rangée conservé quand les données changent", { db: db0 }, async ({ main, other }) => {
  const row = main.locator("[data-row=journee]"); await see(main, "soir2027-01-05"); await row.evaluate(e => e.scrollTo({ left: 200, behavior: "instant" })); const before = await row.evaluate(e => e.scrollLeft); assert.ok(before > 100);
  await other("tasks/z", { title: "Nouvelle", due: "2027-01-05", done: false, createdAt: 2 }); await see(main, "Nouvelle"); assert.equal(await row.evaluate(e => e.scrollLeft), before);
});
test("chaque plat a son illustration", { hash: "#repas", db: db0 }, async ({ main }) => {
  await see(main, "soir2027-01-05"); const cards = await main.locator("button.card").count(); assert.equal(cards, 23); assert.equal(await main.locator("button.card svg.art").count(), 23);
});
const busyWeek = [["04", "07:00", "09:00", "CM", "Bases de données"], ["04", "09:15", "11:15", "TD", "Bases de données"], ["04", "13:00", "16:15", "TP", "Programmation C et Système"], ["05", "07:00", "08:00", "CM", "Programmation C et Système"], ["05", "10:00", "11:00", "TD", "Anglais"], ["05", "13:00", "15:00", "TD", "Algorithmique et structures"], ["06", "07:00", "11:00", "TP", "Réseaux"],
  ["07", "08:00", "10:00", "TD", "Théorie des langages"], ["07", "10:15", "11:45", "CM", "Gestion de projet"], ["07", "14:00", "17:00", "TP", "Bases de données"], ["08", "07:00", "09:00", "TD", "Anglais"], ["08", "09:00", "11:00", "CM", "Programmation C et Système"]]
  .map(([d, a, b, type, name], i) => event("c" + i, { summary: `${type} - GI2 INFO ${name}`, start: { dateTime: `2027-01-${d}T${a}:00Z` }, end: { dateTime: `2027-01-${d}T${b}:00Z` } }));
for (const [width, scheme] of [[360, "light"], [390, "dark"], [768, "dark"], [1280, "light"], [1920, "dark"]])
  test(`mise en page ${width} ${scheme}`, { width, db: full, events: busyWeek }, async ({ page, main, kind }) => {
    await see(main, "Ta journée");
    await page.emulateMedia({ colorScheme: scheme });
    for (const h of ["aujourdhui", "jour", "5 jours", "Week-end", "7 jours", "repas", "courses", "sport", "taches", "reglages"]) {
      const view = /^\d|jour$|end/.test(h); await page.evaluate(h => (location.hash = h), view ? "semaine" : h); await page.waitForTimeout(120);
      if (view) { await main.getByRole("button", { name: h === "jour" ? "Jour" : h, exact: true }).click(); await page.waitForTimeout(120); }
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${h} déborde de ${over}px`);
      const small = await page.evaluate(() => [...document.querySelectorAll("button:not(.block),nav a,input:not([type=checkbox])")].filter(e => e.offsetParent && e.offsetHeight < 44).map(e => e.textContent || e.id)); assert.deepEqual(small, [], h);
      await page.screenshot({ path: `tests/captures/${h}-${width}-${scheme}${kind === "chromium" ? "" : "-" + kind}.png`, fullPage: true });
    }
  });
const task = (title, o = {}) => ({ title, due: "2027-01-05", done: false, createdAt: 1, ...o });
const addTask = async (page, title) => { await page.getByLabel("Nouvelle tâche").fill(title); await page.keyboard.press("Enter"); await see(page.locator("main"), title); };
const signIn = async (scope, password) => { await scope.getByLabel("Mot de passe").fill(password); await scope.getByRole("button", { name: "Se connecter" }).click(); };
test("première visite : connexion, mot de passe faux puis bon", { login: false, password: PASSWORD, db: { "tasks/a": task("Dossier") } }, async ({ page, main, state }) => {
  await main.getByLabel("Mot de passe").waitFor(); assert.equal(await page.locator("nav").isVisible(), false); assert.equal(await main.getByText("Dossier").count(), 0);
  assert.equal(await main.getByLabel("Mot de passe").getAttribute("autocomplete"), "current-password");
  await page.screenshot({ path: "tests/captures/connexion-390.png" });
  await signIn(main, "pas le bon du tout"); await see(main, "Mot de passe incorrect.");
  await signIn(main, PASSWORD); await see(main, "Dossier"); assert.equal(await page.locator("nav").isVisible(), true); assert.equal(await state.innerText(), "À jour, 08:00");
  await page.reload(); await see(main, "Dossier");
});
test("trop d'essais : blocage expliqué", { login: false, password: PASSWORD }, async ({ main }) => {
  for (let i = 0; i < 5; i++) { await signIn(main, "faux faux faux " + i); await main.getByRole("button", { name: "Se connecter", disabled: false }).waitFor(); }
  await signIn(main, PASSWORD); await see(main, "Trop d'essais. Réessaie dans 15 minutes.");
});
test("saisie du mot de passe conservée pendant les synchronisations", { login: false }, async ({ main, refresh }) => {
  const field = main.getByLabel("Mot de passe"); await field.pressSequentially("début"); await refresh(); await refresh(); await new Promise(r => setTimeout(r, 200)); await field.pressSequentially(" fin");
  assert.equal(await field.inputValue(), "début fin");
});
test("hors ligne : modifications comptées, gardées au rechargement de l'app, puis envoyées", { hash: "#taches" }, async ({ page, main, state, ctx, data, refresh }) => {
  await until(async () => (await state.innerText()) === "À jour, 08:00", "à jour"); await ctx.setOffline(true);
  await addTask(page, "Une"); await until(async () => (await state.innerText()) === "Hors ligne, 1 modification en attente", "une en attente");
  await addTask(page, "Deux"); await main.getByRole("checkbox", { name: "Une" }).check(); await until(async () => (await state.innerText()) === "Hors ligne, 3 modifications en attente", "trois en attente");
  await page.screenshot({ path: "tests/captures/hors-ligne-390.png" });
  await ctx.setOffline(false); await refresh(); await until(async () => (await state.innerText()) === "À jour, 08:00", "retour à jour");
  assert.deepEqual(Object.entries(await data()).filter(([k]) => k.startsWith("tasks/")).map(([, d]) => [d.title, d.done]).sort(), [["Deux", false], ["Une", true]]);
});
test("serveur injoignable : données déjà reçues affichées", { db: { "tasks/a": task("Dossier") } }, async ({ page, main, state, ctx }) => {
  await see(main, "Dossier"); await ctx.route("**/api/sync", r => r.fulfill({ status: 502, body: "<html>" })); await page.reload();
  await see(main, "Dossier"); await until(async () => (await state.innerText()) === "Hors ligne", "hors ligne");
});
test("première visite sans serveur : expliqué, puis repris", { db: { "tasks/a": task("Dossier") }, before: () => { const real = window.fetch; window.fetch = (...a) => (window.__up ? real(...a) : Promise.reject(new TypeError("réseau"))); } }, async ({ page, main, refresh }) => {
  await see(main, /Impossible de joindre le serveur/); await page.evaluate(() => { window.__up = true; }); await refresh(); await see(main, "Dossier");
});
test("première visite, adresse refusée par le serveur : expliquée, puis reprise", { login: false, db: { "tasks/a": task("Dossier") } }, async ({ page, main, ctx, server, refresh, kind }) => {
  await main.getByLabel("Mot de passe").waitFor(); server.use(undefined, "https://autre.exemple"); await page.reload();
  await see(main, `Le serveur refuse cette adresse. PUBLIC_URL doit être exactement ${server.url} dans sa configuration.`); await page.screenshot({ path: `tests/captures/adresse-refusee-390-${kind}.png` });
  server.use(); await refresh(); await main.getByLabel("Mot de passe").waitFor(); await ctx.addCookies([server.cookie]); await refresh(); await see(main, "Dossier");
});
test("adresse refusée ensuite : données visibles, modification gardée puis envoyée", { hash: "#taches", db: { "tasks/a": task("Dossier") } }, async ({ page, main, state, server, refresh, data, kind }) => {
  await see(main, "Dossier"); server.use(undefined, "https://autre.exemple"); await addTask(page, "Gardée"); await until(async () => (await state.innerText()) === "Adresse refusée par le serveur, 1 modification en attente", "refus et attente");
  await see(main, "Dossier"); await page.screenshot({ path: `tests/captures/adresse-refusee-attente-390-${kind}.png` });
  server.use(); await refresh(); await until(async () => (await state.innerText()) === "À jour, 08:00", "à jour"); assert.ok(Object.values(await data()).some(d => d.title === "Gardée"));
});
test("session expirée : données visibles, modification envoyée après reconnexion", { hash: "#taches", password: PASSWORD, db: { "tasks/a": task("Dossier") } }, async ({ page, main, dialog, state, server, refresh, data }) => {
  await see(main, "Dossier"); server.db.sessions.endAll(); await refresh(); await see(state, "Reconnecte-toi");
  await see(main, "Dossier"); await addTask(page, "Écrite sans session"); await see(state, /1 modification en attente/);
  await page.screenshot({ path: "tests/captures/reconnexion-390.png" });
  await state.getByRole("button", { name: "Reconnecte-toi" }).click(); await signIn(dialog, PASSWORD);
  await until(async () => (await state.innerText()) === "À jour, 08:00", "à jour"); assert.equal(await dialog.count(), 0);
  assert.ok(Object.values(await data()).some(d => d.title === "Écrite sans session"));
});
test("déconnexion : confirmée s'il reste des modifications, puis plus rien sur l'appareil", { hash: "#taches", db: { "tasks/a": task("Dossier") } }, async ({ page, main, dialog, btn, state, server, refresh }) => {
  await see(main, "Dossier"); server.db.sessions.endAll(); await refresh(); await see(state, "Reconnecte-toi"); await addTask(page, "Perdue");
  await page.evaluate(() => (location.hash = "reglages")); await btn("Se déconnecter", main).click(); await see(dialog, /1 modification/); await btn("Annuler", dialog).click(); await btn("Se déconnecter", main).click();
  await btn("Se déconnecter", dialog).click(); await main.getByLabel("Mot de passe").waitFor();
  const left = await page.evaluate(() => new Promise(ok => { const o = indexedDB.open("tempo"); o.onsuccess = () => { const s = o.result.transaction(["docs", "ops"]), n = []; for (const x of ["docs", "ops"]) s.objectStore(x).count().onsuccess = e => { n.push(e.target.result); if (n.length === 2) ok(n); }; }; }));
  assert.deepEqual(left, [0, 0]);
});
test("déconnexion simple : session fermée sur le serveur, autre onglet compris", { hash: "#reglages" }, async ({ main, btn, server, open }) => {
  const second = await open(); await second.getByRole("button", { name: "Se déconnecter" }).waitFor();
  await btn("Se déconnecter", main).click(); await main.getByLabel("Mot de passe").waitFor(); await second.getByLabel("Mot de passe").waitFor();
  assert.equal(server.db.raw.prepare("SELECT count(*) n FROM sessions").get().n, 0);
});
test("déconnexion impossible sans réseau : rien n'est effacé", { hash: "#reglages" }, async ({ page, main, btn, ctx }) => {
  await btn("Se déconnecter", main).waitFor(); await ctx.setOffline(true); await btn("Se déconnecter", main).click(); await told(page, /réseau/); await btn("Se déconnecter", main).waitFor();
});
test("tous les appareils déconnectés après confirmation", { hash: "#reglages" }, async ({ main, dialog, btn, server }) => {
  server.db.sessions.touch("autre", new Date(NOW).getTime()); const n = () => server.db.raw.prepare("SELECT count(*) n FROM sessions").get().n;
  await btn("Déconnecter tous les appareils", main).click(); await dialog.waitFor(); assert.equal(n(), 2);
  await btn("Tout déconnecter", dialog).click(); await main.getByLabel("Mot de passe").waitFor(); assert.equal(n(), 0);
});
test("sans stockage local : utilisable en ligne, et signalé", { hash: "#taches", before: () => { IDBFactory.prototype.open = () => { throw new Error("refusé"); }; } }, async ({ page, main, data }) => {
  await told(page, "Hors ligne indisponible sur ce navigateur."); await addTask(page, "Quand même"); assert.ok(Object.values(await data()).some(d => d.title === "Quand même"));
  await page.evaluate(() => (location.hash = "reglages")); await see(main, "Hors ligne indisponible sur ce navigateur.");
});
test("enregistrement impossible sur l'appareil : signalé, saisie rendue", { hash: "#taches" }, async ({ page, main, data }) => {
  await data(); await page.evaluate(() => { IDBObjectStore.prototype.add = () => { throw new DOMException("plein", "QuotaExceededError"); }; });
  await page.getByLabel("Nouvelle tâche").fill("X"); await page.keyboard.press("Enter"); await told(page, /Stockage plein/);
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "X"); assert.equal(await main.getByRole("checkbox").count(), 0);
});
// Demande vraiment refusée, sa clé est déjà prise : seul le nom de l'erreur est remplacé.
const fullStorage = () => {
  const { add } = IDBObjectStore.prototype; window.cuts = 0;
  IDBObjectStore.prototype.add = function (op) { window.cuts++; add.call(this, op, 1); return add.call(this, op, 1); };
  for (const { prototype } of [IDBRequest, IDBTransaction]) {
    const { get } = Object.getOwnPropertyDescriptor(prototype, "error");
    Object.defineProperty(prototype, "error", { get() { const e = get.call(this); return e?.name === "ConstraintError" ? new DOMException("plein", "QuotaExceededError") : e; } });
  }
};
// Coupe la connexion au stockage comme Safari en arrière-plan : les prochaines transactions échouent. kept : leur écriture avait réussi juste avant.
const cutStorage = ({ times = 1, mode, name = "UnknownError", kept } = {}) => {
  const { transaction } = IDBDatabase.prototype; window.cuts = 0;
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args);
    if (window.cuts === times || (mode && mode !== args[1])) return tx;
    window.cuts++; this.close();
    if (name) Object.defineProperty(tx, "error", { value: new DOMException("Connection to Indexed Database server lost.", name) });
    if (kept) tx.addEventListener("complete", e => { e.stopImmediatePropagation(); tx.dispatchEvent(new Event("abort")); }); else queueMicrotask(() => tx.abort());
    return tx;
  };
};
const cutCount = page => page.evaluate(() => window.cuts), noSync = r => r.fulfill({ status: 502, body: "<html>" }), taskTitles = async data => Object.values(await data()).map(d => d.title).filter(Boolean).sort();
for (const [by, fail, arg] of [["la demande", fullStorage], ["la transaction", cutStorage, { times: 9, name: "QuotaExceededError" }]]) test(`stockage plein annoncé par ${by} : dit clairement, saisie rendue, pas de nouvel essai`, { hash: "#taches" }, async ({ page, main, data }) => {
  await data(); await page.evaluate(fail, arg);
  await page.getByLabel("Nouvelle tâche").fill("X"); await page.keyboard.press("Enter"); await told(page, "Stockage plein : modification non enregistrée.");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "X"); assert.equal(await main.getByRole("checkbox").count(), 0); assert.equal(await cutCount(page), 1);
});
for (const kept of [false, true]) test(`stockage coupé ${kept ? "juste après une écriture réussie" : "pendant un enregistrement"} : refait sans message, compté et envoyé une seule fois`, { hash: "#taches" }, async ({ page, main, state, ctx, data, refresh }) => {
  const waiting = () => until(async () => (await state.innerText()) === "Hors ligne, 1 modification en attente", "une seule modification en attente");
  await data(); await ctx.route("**/api/sync", noSync); await page.evaluate(cutStorage, { kept }); await addTask(page, "Une"); await waiting();
  assert.equal(await page.locator("#toast").textContent(), ""); assert.equal(await cutCount(page), 1); await page.reload(); await see(main, "Une"); await waiting();
  const sent = page.waitForRequest(r => r.url().endsWith("/api/sync") && r.postDataJSON().ops.length > 0); await ctx.unroute("**/api/sync"); await refresh();
  assert.equal((await sent).postDataJSON().ops.length, 1); await see(state, "À jour"); assert.deepEqual(await taskTitles(data), ["Une"]);
});
for (const name of ["UnknownError", null]) test(`stockage coupé deux fois de suite${name ? "" : ", sans cause donnée"} : signalé, saisie rendue, puis enregistré`, { hash: "#taches" }, async ({ page, main, data }) => {
  const field = page.getByLabel("Nouvelle tâche"); await data(); await page.evaluate(cutStorage, { times: 2, name });
  await field.fill("X"); await page.keyboard.press("Enter"); await told(page, "Modification non enregistrée sur cet appareil. Réessaie.");
  assert.equal(await field.inputValue(), "X"); assert.equal(await main.getByRole("checkbox").count(), 0); assert.equal(await cutCount(page), 2);
  await page.keyboard.press("Enter"); await until(async () => (await taskTitles(data)).join() === "X", "enregistrée une fois"); assert.equal(await main.getByRole("checkbox").count(), 1);
});
test("stockage coupé à l'ouverture : l'app s'affiche avec tout ce qu'elle gardait", { hash: "#taches", db: { "tasks/a": task("Dossier") }, before: cutStorage }, async ({ page, main, state, ctx }) => {
  await see(main, "Dossier"); assert.equal(await cutCount(page), 1); await ctx.route("**/api/sync", noSync); await addTask(page, "Une"); await see(state, "Hors ligne, 1 modification en attente");
  await page.reload(); await see(main, "Dossier"); await see(main, "Une"); await see(state, "Hors ligne, 1 modification en attente"); assert.equal(await cutCount(page), 1);
});
for (const [when, arg] of [["en lisant", { mode: "readonly" }], ["en rangeant la réponse", { mode: "readwrite" }], ["juste après avoir rangé la réponse", { mode: "readwrite", kept: true }]]) test(`stockage coupé pendant une synchronisation, ${when} : tout est reçu et envoyé`, { hash: "#taches", db: { "tasks/a": task("Dossier") } }, async ({ page, main, state, ctx, data, server, refresh }) => {
  await see(main, "Dossier"); await ctx.route("**/api/sync", noSync); await addTask(page, "Une"); await see(state, "Hors ligne, 1 modification en attente");
  server.db.write([{ type: "put", path: "tasks/z", data: task("Depuis le PC") }]); await page.evaluate(cutStorage, arg); await ctx.unroute("**/api/sync"); await refresh();
  await see(main, "Depuis le PC"); await see(state, "À jour"); assert.equal(await cutCount(page), 1); assert.deepEqual(await taskTitles(data), ["Depuis le PC", "Dossier", "Une"]);
  await ctx.route("**/api/sync", noSync); await page.reload(); for (const t of ["Depuis le PC", "Dossier", "Une"]) await see(main, t); await until(async () => (await state.innerText()) === "Hors ligne", "plus rien en attente");
});
test("autre appareil : tâche visible en 30 secondes, saisie conservée", { hash: "#taches", install: true }, async ({ page, main, server, state }) => {
  await until(async () => /À jour/.test(await state.innerText()), "à jour"); await page.getByLabel("Nouvelle tâche").pressSequentially("Ache");
  server.db.write([{ type: "put", path: "tasks/z", data: task("Depuis le PC") }]); await page.clock.runFor(31e3); await see(main, "Depuis le PC");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "Ache");
});
test("synchronisation sans nouveauté : l'écran n'est pas redessiné sous le doigt", { hash: "#semaine", db: db0 }, async ({ page, main, btn, data, ctx, state, refresh }) => {
  await data(); const day = await btn(/samedi 9 janvier/, main).boundingBox(); await page.mouse.move(day.x + 9, day.y + 9); await page.mouse.down();
  await page.evaluate(() => { document.querySelector("main").firstElementChild.dataset.same = "oui"; });
  await ctx.setOffline(true); await refresh(); await see(state, "Hors ligne"); await ctx.setOffline(false); await refresh(); await see(state, "À jour"); await refresh(); await new Promise(r => setTimeout(r, 150));
  assert.equal(await main.locator("[data-same]").count(), 1); await page.mouse.up(); await see(main, "soir2027-01-09");
});
test("retour au premier plan : synchronisé", { db: {} }, async ({ page, main, server, data }) => {
  await data(); server.db.write([{ type: "put", path: "tasks/z", data: task("Depuis le PC") }]); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await see(main, "Depuis le PC");
});
test("échange de repas hors ligne : un seul lot, retrouvé sur le serveur", { hash: "#repas", db: db0 }, async ({ page, main, dialog, btn, data, ctx, refresh, state }) => {
  await btn(/soir2027-01-05/, main).click(); await ctx.setOffline(true); await dialog.getByLabel("Déplacer vers").selectOption("2027-01-07"); await see(state, "Hors ligne, 1 modification en attente");
  const sent = page.waitForRequest(r => r.url().endsWith("/api/sync") && r.postDataJSON().ops.length > 0); await ctx.setOffline(false); await refresh();
  const { ops } = (await sent).postDataJSON(); assert.deepEqual([ops.length, ops[0].items.length], [1, 2]);
  await until(async () => (await data())["meals/2027-01-07_soir"].title === "soir2027-01-05", "échange"); assert.equal((await data())["meals/2027-01-05_soir"].title, "soir2027-01-07");
});
test("modification refusée : expliquée et annulée", { hash: "#taches" }, async ({ page, main, data }) => {
  await page.getByLabel("Nouvelle tâche").fill("x".repeat(70 * 1024)); await page.keyboard.press("Enter");
  await told(page, "Modification refusée par le serveur, j'ai remis la version précédente."); await until(async () => (await main.getByRole("checkbox").count()) === 0, "tâche retirée"); await data();
});
test("cours actualisés à la demande", { hash: "#reglages", courses: async db => db.write([{ type: "put", path: "status/courses", data: { readAt: NOW, error: null } }]) }, async ({ page, main, btn }) => {
  await see(main, "Cours lus à 07:55"); await btn("Actualiser", main).click(); await see(main, "Cours lus à 08:00"); await told(page, "Cours actualisés.");
});
test("cours : erreur du calendrier affichée après « Actualiser »", { hash: "#reglages", courses: async db => db.write([{ type: "put", path: "status/courses", data: { readAt: "2027-01-05T06:55:00Z", error: "Calendrier injoignable." } }]) }, async ({ page, main, btn }) => {
  await btn("Actualiser", main).click(); await see(main, "Calendrier injoignable. Dernière lecture à 07:55."); assert.notEqual(await message(page).innerText(), "Cours actualisés.");
});
test("actualiser les cours : erreur du serveur signalée", { hash: "#reglages" }, async ({ page, main, btn }) => {
  await see(main, "Cours lus à 07:55"); await page.route("**/api/courses", r => r.fulfill({ status: 500, body: "{}" })); await btn("Actualiser", main).click(); await told(page, "Cours non actualisés. Réessaie plus tard.");
});
test("actualiser les cours sans réseau : expliqué", { hash: "#reglages" }, async ({ page, main, btn, ctx }) => {
  await see(main, "Cours lus à 07:55"); await ctx.setOffline(true); await btn("Actualiser", main).click(); await told(page, "Il faut du réseau pour actualiser les cours."); await see(main, "Cours lus à 07:55");
});
test("date illisible déjà enregistrée : l'écran s'affiche et la tâche se corrige", { hash: "#taches", db: { "tasks/a": { title: "Vieille erreur", due: "20270-01-05", done: false, createdAt: 1 }, "tasks/b": { title: "Autre tâche", due: null, done: false, createdAt: 2 } } }, async ({ main, dialog, btn, data }) => {
  await see(main, "Autre tâche"); await btn("Modifier « Vieille erreur »", main).click(); await dialog.getByLabel("Date, facultative").fill("2027-01-06"); await btn("Enregistrer", dialog).click();
  await until(async () => (await data())["tasks/a"].due === "2027-01-06", "date corrigée"); await see(main, "6 janv.");
});
test("année mal tapée : refusée partout où une date se saisit", { hash: "#taches", db: { ...w1, "tasks/b": { title: "Autre tâche", due: null, done: false, createdAt: 2 } } }, async ({ page, main, dialog, btn, data }) => {
  // Sans limites sur le champ : c'est le contrôle de l'app qui est essayé, pas celui du navigateur.
  const wrong = input => input.evaluate(e => { e.removeAttribute("max"); e.value = "20270-01-05"; }), refused = () => told(page, "Vérifie la date saisie."), rows = async type => Object.entries(await data()).filter(([p]) => p.startsWith(type)).map(([, d]) => [d.title, d.due]);
  await see(main, "Autre tâche"); await page.getByLabel("Nouvelle tâche").fill("Mal datée"); await wrong(page.locator("#quick-due")); await btn("Ajouter").click(); await refused(); assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "Mal datée");
  await btn("Modifier « Autre tâche »", main).click(); await wrong(dialog.getByLabel("Date, facultative")); await btn("Enregistrer", dialog).click(); await refused(); await btn("Annuler", dialog).click();
  assert.deepEqual(await rows("tasks/"), [["Autre tâche", null]]);
  await page.evaluate(() => (location.hash = "sport")); await btn("Planifier", main).click(); await wrong(dialog.getByLabel("Jour")); await btn("Enregistrer", dialog).click(); await refused(); await btn("Annuler", dialog).click(); assert.deepEqual(await rows("sessions/"), []);
});
test("repas déplacé vers un jour vide : un seul plat, des courses justes", { hash: "#repas", db: { "settings/meals": settings, ...weekDocs([meal("2027-01-05", "soir")]) } }, async ({ page, main, dialog, btn, data }) => {
  await btn(/soir2027-01-05/, main).click(); await dialog.getByLabel("Déplacer vers").selectOption("2027-01-07"); await dialog.waitFor({ state: "detached" });
  assert.deepEqual(Object.keys(await data()).filter(p => p.startsWith("meals/")), ["meals/2027-01-07_soir"]);
  assert.equal(await main.locator("button.card").count(), 1); await page.evaluate(() => (location.hash = "courses")); await see(main, "100 g");
});
const allDay = { summary: "Semaine projet", start: { date: "2027-01-05" }, end: { date: "2027-01-06" } };
test("accueil : une journée entière n'est pas une journée finie", { events: [event("j", allDay)] }, async ({ main, dialog, btn }) => {
  const hero = main.locator(".hero"); await see(hero, "Semaine projet"); await see(hero, "Toute la journée"); assert.equal(await hero.getByText("C'est tout").count(), 0);
  await btn("Voir le cours", hero).click(); await see(dialog, "Toute la journée");
});
test("accueil : matinée finie, on ne parle pas de soirée", { db: { ...w1, ...s1({ time: "06:00", minutes: 30 }) } }, async ({ main }) => {
  await see(main, "C'est tout pour aujourd'hui"); await see(main, "Profite de ta journée");
});
test("nom fait d'espaces refusé, la fenêtre reste ouverte", { hash: "#taches", db: { ...w1, "tasks/a": { title: "Dossier", due: null, done: false, createdAt: 1 } } }, async ({ page, main, dialog, btn, data }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Tâche").fill("   "); await btn("Enregistrer", dialog).click(); await told(page, "Remplis le champ « Tâche ».");
  await btn("Annuler", dialog).click(); assert.equal((await data())["tasks/a"].title, "Dossier");
  await page.evaluate(() => (location.hash = "sport")); await btn("Modifier Haut du corps", main).click(); await dialog.getByLabel("Nom").fill(" "); await btn("Enregistrer", dialog).click(); await btn("Annuler", dialog).click();
  assert.equal((await data())["workouts/w"].name, "Haut du corps");
});
test("élément supprimé ailleurs pendant sa modification : signalé, saisie gardée", { hash: "#taches", db: { ...w1, "tasks/a": { title: "Dossier", due: null, done: false, createdAt: 1 }, "tasks/b": { title: "Autre", due: null, done: false, createdAt: 2 } } }, async ({ page, main, dialog, btn, server, refresh, data }) => {
  const gone = async path => { server.db.write([{ type: "remove", path }]); await refresh(); };
  await btn("Modifier « Dossier »", main).click(); await dialog.getByLabel("Tâche").fill("Long texte"); await gone("tasks/a"); await until(async () => !(await main.getByText("Dossier").count()), "tâche retirée");
  await btn("Enregistrer", dialog).click(); await told(page, "Cette tâche a été supprimée sur un autre appareil."); assert.equal(await dialog.getByLabel("Tâche").inputValue(), "Long texte"); await btn("Annuler", dialog).click();
  await page.evaluate(() => (location.hash = "sport")); await btn("Modifier Haut du corps", main).click(); await gone("workouts/w"); await until(async () => !(await main.getByText("Haut du corps").count()), "séance type retirée");
  await btn("Enregistrer", dialog).click(); await told(page, "Cette séance type a été supprimée sur un autre appareil."); await btn("Annuler", dialog).click(); assert.equal((await data())["workouts/w"], undefined);
});
for (const weekly of [false, true]) test(`séance supprimée ailleurs puis déplacée : rien n'est créé, répétée : ${weekly}`, { hash: "#sport", db: { ...w1, ...s1({ weekly }) } }, async ({ page, main, dialog, btn, server, refresh, data }) => {
  await btn("Haut du corps, mardi 5 janvier", main).click(); await btn("Déplacer", dialog).click(); server.db.write([{ type: "remove", path: "sessions/s" }]); await refresh(); await see(main, "Aucune séance cette semaine.");
  await dialog.getByLabel("Jour").fill("2027-01-07"); await btn("Enregistrer", dialog).click(); await told(page, "Cette séance a été supprimée sur un autre appareil."); await btn("Annuler", dialog).click();
  await refresh(); await see(main, "Aucune séance cette semaine."); assert.deepEqual(Object.keys(await data()).filter(p => p.startsWith("sessions/")), []);
});
const slow = { "settings/meals": settings, "weights/2026-12-15": { kg: 70 }, "weights/2027-01-05": { kg: 70 } };
test("cible changée à la main : le conseil repart de zéro", { hash: "#reglages", db: slow }, async ({ main, dialog, btn, data }) => {
  const advice = main.getByRole("button", { name: /Passer à/ }), change = async (label, value) => { await btn("Modifier", main).click(); await dialog.getByLabel(label).fill(value); await btn("Enregistrer", dialog).click(); await dialog.waitFor({ state: "detached" }); };
  await advice.waitFor(); await change("Mes critères", "Sans poisson"); assert.equal((await data())["settings/meals"].kcalChangedAt, undefined); await advice.waitFor();
  await change("Cible par jour", "3400"); assert.equal((await data())["settings/meals"].kcalChangedAt, "2027-01-05"); await see(main, "Il faut au moins deux semaines"); assert.equal(await advice.count(), 0);
});
const move = async ({ main, dialog, btn }, day, all) => { await btn("Haut du corps, mardi 5 janvier", main).click(); await btn("Déplacer", dialog).click(); await dialog.getByLabel("Jour").fill(day); if (all) await dialog.getByRole("checkbox").check(); await btn("Enregistrer", dialog).click(); };
const sessionsIn = async data => Object.entries(await data()).filter(([p]) => p.startsWith("sessions/")).map(([, d]) => d).sort((a, b) => a.date.localeCompare(b.date));
test("séance faite puis déplacée : toujours cochée", { hash: "#sport", db: { ...w1, ...s1({ doneDates: ["2027-01-05"] }) } }, async t => {
  await move(t, "2027-01-07"); await t.dialog.waitFor({ state: "detached" }); assert.deepEqual((await sessionsIn(t.data)).map(s => [s.date, s.doneDates]), [["2027-01-07", ["2027-01-07"]]]); await t.main.locator(".tick").waitFor();
});
test("séance répétée faite puis déplacée seule : toujours cochée", { hash: "#sport", db: { ...w1, ...s1({ weekly: true, date: "2026-12-29", doneDates: ["2026-12-29", "2027-01-05"] }) } }, async t => {
  await move(t, "2027-01-07"); await t.dialog.waitFor({ state: "detached" }); const [old, one] = await sessionsIn(t.data); assert.deepEqual([one.date, one.weekly, one.doneDates, old.skippedDates], ["2027-01-07", false, ["2027-01-07"], ["2027-01-05"]]);
});
test("série déplacée : le passé et les séances cochées sont gardés", { hash: "#sport", db: { ...w1, ...s1({ weekly: true, date: "2026-12-29", doneDates: ["2026-12-29", "2027-01-05"] }) } }, async t => {
  await move(t, "2027-01-04", true); await t.dialog.waitFor({ state: "detached" }); const [old, next] = await sessionsIn(t.data); assert.deepEqual([old.until, next.date, next.doneDates], ["2027-01-05", "2027-01-04", ["2027-01-04"]]);
  assert.equal(await t.main.locator("button.card").count(), 1); await t.page.locator("#prev").click(); assert.equal(await t.main.locator("button.card").count(), 1);
});
test("série avancée avant sa séance précédente : refusée, sans doublon", { hash: "#sport", db: { ...w1, ...s1({ weekly: true, date: "2026-12-22" }) } }, async t => {
  await move(t, "2026-12-29", true); await told(t.page, "Choisis un jour après la séance précédente, mardi 29 décembre."); await btnCancel(t); assert.equal((await sessionsIn(t.data)).length, 1);
});
test("première séance d'une série avancée de deux semaines : permise", { hash: "#sport", db: { ...w1, ...s1({ weekly: true }) } }, async t => {
  await move(t, "2026-12-22", true); await t.dialog.waitFor({ state: "detached" }); assert.deepEqual((await sessionsIn(t.data)).map(s => s.date), ["2026-12-22"]);
});
const weighings = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`weights/2026-12-${String(10 + i)}`, { kg: 70 + i }]));
test("pesée supprimée après confirmation, même ancienne", { hash: "#reglages", db: weighings }, async ({ page, main, dialog, btn, data }) => {
  const count = async () => Object.keys(await data()).filter(p => p.startsWith("weights/")).length;
  await btn("Supprimer la pesée du samedi 19 décembre", main).click(); await see(dialog, "79 kg"); await btn("Annuler", dialog).click(); assert.equal(await count(), 10);
  await btn("Supprimer la pesée du samedi 19 décembre", main).click(); await btn("Supprimer", dialog).click(); await dialog.waitFor({ state: "detached" }); assert.equal(await count(), 9); assert.equal(await main.getByText("79 kg").count(), 0);
  await main.getByText("Pesées plus anciennes").click(); await btn("Supprimer la pesée du jeudi 10 décembre", main).click(); await btn("Supprimer", dialog).click(); await dialog.waitFor({ state: "detached" }); assert.equal(await count(), 8);
});
test("première fois : les critères se renseignent", { hash: "#reglages" }, async ({ main, dialog, btn, data }) => {
  await btn("Renseigner", main).click(); const values = { "Mes critères": "Sans porc", "Minimum par jour": 2500, "Cible par jour": 3000, "Déjeuner au CROUS": 700, "Protéines par jour": 100, "Temps de cuisine en semaine": 25, "Temps de cuisine le week-end": 40, "Budget minimum": 40, "Budget maximum": 70, "Matériel": "four, poêle" };
  for (const [label, value] of Object.entries(values)) await dialog.getByLabel(label).fill(String(value));
  await btn("Enregistrer", dialog).click(); await see(main, "Sans porc"); const s = (await data())["settings/meals"]; assert.deepEqual([s.kcalTarget, s.equipment], [3000, ["four", "poêle"]]);
});
test("budget minimum au-dessus du maximum refusé", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn, data }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Budget minimum").fill("90"); await btn("Enregistrer", dialog).click(); await told(page, "Le budget maximum doit être au moins égal au minimum, 90 €.");
  assert.equal((await data())["settings/meals"].budgetMin, 40); await dialog.getByLabel("Budget maximum").fill("90"); await btn("Enregistrer", dialog).click(); await until(async () => (await data())["settings/meals"].budgetMin === 90, "budget enregistré");
});
for (const width of [390, 1280]) test(`message d'erreur lisible dans la fenêtre ouverte, ${width}`, { hash: "#reglages", width, db: slow }, async ({ page, main, dialog, btn }) => {
  await btn("Noter mon poids", main).click(); await dialog.getByLabel("Poids").fill("7"); await btn("Enregistrer", dialog).click(); await told(page, "Vérifie le poids saisi.");
  await page.screenshot({ path: `tests/captures/message-${width}.png` });
  await btn("Annuler", dialog).click(); await until(async () => (await page.locator("#toast").textContent()) === "", "message effacé avec la fenêtre");
  await btn("Modifier", main).click(); await dialog.getByLabel("Cible par jour").fill("2000"); await btn("Enregistrer", dialog).click(); await told(page, /La cible doit être au moins égale au minimum, 2\s500 kcal/);
  const save = await btn("Enregistrer", dialog).boundingBox(); assert.ok(save.y + save.height <= 800, "bouton poussé hors de l'écran par le message");
});
test("restes avant la cuisson : refus lisible dans la recette", { hash: "#repas", db: { ...db0, "meals/2027-01-07_soir": meal("2027-01-07", "soir", { batchOf: "2027-01-05_soir", ingredients: [] }) } }, async ({ page, main, dialog, btn }) => {
  await btn(/soir2027-01-05/, main).click(); await dialog.getByLabel("Déplacer vers").selectOption("2027-01-08"); await told(page, /tu mangerais les restes/);
});
test("déconnexion partout sans réseau : expliquée dans la fenêtre", { hash: "#reglages" }, async ({ page, main, dialog, btn, ctx }) => {
  await btn("Déconnecter tous les appareils", main).click(); await ctx.setOffline(true); await btn("Tout déconnecter", dialog).click(); await told(page, "Il faut du réseau pour te déconnecter.");
});
test("saisie gardée en touchant le bord, à côté, ou en relâchant la souris dehors", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn }) => {
  await btn("Noter mon poids", main).click(); const kg = dialog.getByLabel("Poids"); await kg.fill("72"); await page.waitForTimeout(300);
  const box = await dialog.boundingBox(), title = await dialog.locator("h2").boundingBox(), field = await kg.boundingBox();
  for (const [x, y] of [[box.x + 6, box.y + box.height / 2], [box.x + 80, title.y + title.height + 5], [box.x + 80, box.y + box.height - 6], [box.x + 80, 20]]) await page.mouse.click(x, y);
  await page.mouse.move(field.x + 40, field.y + 20); await page.mouse.down(); await page.mouse.move(field.x + 40, 20, { steps: 4 }); await page.mouse.up();
  assert.equal(await kg.inputValue(), "72");
});
test("rien de saisi : toucher à côté ferme la fenêtre, pas son bord", { hash: "#repas", db: db0 }, async ({ page, main, dialog, btn }) => {
  await btn(/soir2027-01-05/, main).click(); await page.waitForTimeout(300); const box = await dialog.boundingBox();
  await page.mouse.click(box.x + 6, box.y + box.height - 40); assert.equal(await dialog.count(), 1); await page.mouse.click(box.x + 80, 20); await dialog.waitFor({ state: "detached" });
});
test("reconnexion remise à plus tard", { hash: "#taches", db: { "tasks/a": task("Dossier") } }, async ({ page, main, dialog, btn, state, server, refresh }) => {
  await see(main, "Dossier"); server.db.sessions.endAll(); await refresh(); await state.getByRole("button", { name: "Reconnecte-toi" }).click();
  await dialog.getByLabel("Mot de passe").fill("début"); await btn("Plus tard", dialog).click(); await dialog.waitFor({ state: "detached" }); await see(main, "Dossier");
});
test("retour arrière : ferme la fenêtre, puis change d'écran", { db: { ...slow, "tasks/a": task("Dossier") } }, async ({ page, main, dialog, btn }) => {
  const title = page.locator("h1"), go = hash => page.evaluate(h => (location.hash = h), hash);
  await go("reglages"); await btn("Noter mon poids", main).click(); await page.goBack(); await dialog.waitFor({ state: "detached" }); assert.equal(await title.innerText(), "Réglages");
  await page.goBack(); await see(title, "Mardi 5 janvier");
  // Une fenêtre déjà fermée ne compte pas comme une étape.
  await go("reglages"); for (let i = 0; i < 2; i++) { await btn("Noter mon poids", main).click(); await btn("Annuler", dialog).click(); await dialog.waitFor({ state: "detached" }); }
  await go("taches"); await btn(/Modifier « Dossier »/, main).click(); await page.goBack(); await dialog.waitFor({ state: "detached" }); assert.equal(await title.innerText(), "Tâches");
  await page.goBack(); await see(title, "Réglages"); await page.goBack(); await see(title, "Mardi 5 janvier");
});
test("retour arrière après un rechargement : une seule étape par écran", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn }) => {
  const title = page.locator("h1"); await page.evaluate(() => (location.hash = "taches")); await see(title, "Tâches"); await page.evaluate(() => (location.hash = "reglages")); await see(title, "Réglages");
  await btn("Noter mon poids", main).click(); await page.reload(); await btn("Noter mon poids", main).click(); await btn("Annuler", dialog).click(); await dialog.waitFor({ state: "detached" });
  await page.goBack(); await see(title, "Tâches");
});
test("fenêtres nommées pour les lecteurs d'écran", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn }) => {
  await btn("Noter mon poids", main).click(); await page.getByRole("dialog", { name: "Noter mon poids" }).waitFor(); await btn("Annuler", dialog).click();
  await btn("Modifier", main).click(); await page.getByRole("dialog", { name: "Critères des repas" }).waitFor();
});
test("app rouverte le lendemain : le bon jour tout de suite, même sans réseau", { db: { ...db0, "tasks/a": task("Pour mercredi", { due: "2027-01-06" }) } }, async ({ page, main, dialog, btn, ctx }) => {
  await see(main, "soir2027-01-05"); await ctx.setOffline(true); await page.clock.setFixedTime(new Date("2027-01-06T07:00:00Z")); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await see(page.locator("h1"), "Mercredi 6 janvier"); await see(main, "Pour mercredi"); await see(main, "soir2027-01-06");
  await page.evaluate(() => (location.hash = "reglages")); await btn("Noter mon poids", main).click(); assert.equal(await dialog.getByLabel("Date").inputValue(), "2027-01-06");
});
test("app rouverte plus tard dans la journée : le moment suit l'heure", { db: db0, events: [event("a", { start: { dateTime: "2027-01-05T06:00:00Z" }, end: { dateTime: "2027-01-05T08:00:00Z" } }), event("b", { summary: "CM - GI2 INFO Réseaux", start: { dateTime: "2027-01-05T13:00:00Z" }, end: { dateTime: "2027-01-05T15:00:00Z" } })] }, async ({ page, main }) => {
  const hero = main.locator(".hero"); await see(hero, "Anglais"); await page.clock.setFixedTime(new Date("2027-01-05T14:00:00Z")); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await see(hero, "Réseaux"); await see(hero, "En cours jusqu'à 16:00");
});
test("depuis l'accueil, tout ouvre la semaine en cours", { hash: "#semaine", db: db0 }, async ({ page, main, btn }) => {
  const title = page.locator("h1"), home = async () => { await btn("Semaine suivante").click(); await see(title, "11 au 17 janvier"); await page.evaluate(() => (location.hash = "aujourdhui")); await see(title, "Mardi 5 janvier"); };
  await btn(/vendredi 8 janvier/, main).click(); await home(); await btn("Ma semaine", main).click(); await see(title, "4 au 10 janvier"); assert.equal(await btn(/mardi 5 janvier/, main).getAttribute("aria-current"), "date");
  await home(); await main.locator("a.tile[href='#courses']").click(); await see(title, "4 au 10 janvier"); await see(main, "Épicerie");
});
test("liste dépliée et élément choisi gardés quand les données changent", { hash: "#reglages", db: weighings }, async ({ page, main, dialog, btn, other }) => {
  await main.getByText("Pesées plus anciennes").click(); await btn("Supprimer la pesée du jeudi 10 décembre", main).focus();
  await other("weights/2027-01-04", { kg: 90 }); await see(main, "90 kg");
  assert.equal(await main.locator("details[open]").count(), 1); assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Supprimer la pesée du jeudi 10 décembre");
  await btn("Supprimer la pesée du jeudi 10 décembre", main).click(); await btn("Supprimer", dialog).click(); await dialog.waitFor({ state: "detached" }); await until(async () => !(await main.getByText("jeudi 10 décembre").count()), "pesée supprimée"); assert.equal(await main.locator("details[open]").count(), 1);
});
test("points à vérifier : restent dépliés", { hash: "#repas", db: { ...db0, "meals/2027-01-05_soir": meal("2027-01-05", "soir", { kcal: 20 }) } }, async ({ main, other }) => {
  await main.locator("summary").click(); await other("meals/2027-01-06_soir", meal("2027-01-06", "soir", { title: "Plat du PC" })); await see(main, "Plat du PC"); assert.equal(await main.locator("details[open]").count(), 1);
});
test("rien de nouveau : l'accueil n'est pas redessiné toutes les 30 secondes", { db: db0, install: true }, async ({ page, main, state }) => {
  await until(async () => /À jour/.test(await state.innerText()), "à jour"); await main.locator("button.card").first().focus(); const card = () => page.evaluate(() => (document.querySelector("main").firstElementChild.same ??= Math.random()));
  const before = await card(); await page.clock.runFor(31e3); assert.equal(await card(), before); assert.match(await page.evaluate(() => document.activeElement.className), /card/);
});
test("répétition arrêtée : la séance faite reste, même cochée ailleurs entre-temps", { hash: "#sport", db: { ...w1, ...s1({ weekly: true }) } }, async ({ main, dialog, btn, data, other }) => {
  await btn("Haut du corps, mardi 5 janvier", main).click(); await other("sessions/s", { ...s1({ weekly: true })["sessions/s"], doneDates: ["2027-01-05"] }); await main.locator(".tick").waitFor();
  await btn("Arrêter la répétition", dialog).click(); await dialog.waitFor({ state: "detached" }); assert.equal((await data())["sessions/s"].until, "2027-01-06"); await main.locator(".tick").waitFor(); assert.equal(await main.getByText("chaque semaine").count(), 0);
  await btn("Haut du corps, mardi 5 janvier", main).click(); await btn("Déplacer", dialog).waitFor(); assert.equal(await btn("Arrêter la répétition", dialog).count(), 0); await btn("Fermer", dialog).click();
  await btn("Semaine suivante").click(); await see(main, "Aucune séance cette semaine.");
});
test("vieille tâche cochée : en tête des tâches faites", { hash: "#taches", db: { ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`tasks/f${i}`, task("Faite " + i, { done: true, createdAt: 100 + i })])), "tasks/a": task("Rendre le livre", { due: null }) } }, async ({ main, data }) => {
  const book = main.getByRole("checkbox", { name: "Rendre le livre" }); await book.check(); await until(async () => (await data())["tasks/a"].done, "tâche faite");
  assert.deepEqual((await main.locator(".check.done label").allInnerTexts()).slice(0, 2), ["Rendre le livre", "Faite 24"]); assert.equal((await data())["tasks/a"].doneAt, Date.parse(NOW));
  await book.uncheck(); await see(main, "Sans date"); assert.deepEqual([(await data())["tasks/a"].done, (await data())["tasks/a"].doneAt], [false, null]);
});
test("pesée datée de demain refusée, même sans contrôle du navigateur", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn, data }) => {
  await btn("Noter mon poids", main).click(); const date = dialog.getByLabel("Date"); await date.evaluate(e => e.removeAttribute("max")); await date.fill("2027-01-06"); await dialog.getByLabel("Poids").fill("70");
  await btn("Enregistrer", dialog).click(); await told(page, "Vérifie la date saisie."); assert.equal((await data())["weights/2027-01-06"], undefined);
  await date.fill("2027-01-04"); await btn("Enregistrer", dialog).click(); await dialog.waitFor({ state: "detached" }); assert.deepEqual((await data())["weights/2027-01-04"], { kg: 70 });
});
test("modifié sur deux appareils : seuls les champs touchés sont enregistrés", { hash: "#reglages", db: { ...slow, ...w1, "tasks/a": task("Dossier") } }, async ({ page, main, dialog, btn, data, other }) => {
  const save = async () => { await btn("Enregistrer", dialog).click(); await dialog.waitFor({ state: "detached" }); };
  await btn("Modifier", main).click(); await dialog.getByLabel("Mes critères").fill("Sans poisson"); await other("settings/meals", { ...settings, kcalTarget: 3400, kcalChangedAt: "2027-01-04", budgetMax: 90 }); await see(main, "90 €"); await save();
  const s = (await data())["settings/meals"]; assert.deepEqual([s.criteria, s.kcalTarget, s.kcalChangedAt, s.budgetMax], ["Sans poisson", 3400, "2027-01-04", 90]);
  await page.evaluate(() => (location.hash = "taches")); await btn("Modifier « Dossier »", main).click(); await dialog.getByLabel("Date").fill("2027-01-08"); await other("tasks/a", task("Dossier complet")); await see(main, "Dossier complet"); await save();
  const t = (await data())["tasks/a"]; assert.deepEqual([t.title, t.due], ["Dossier complet", "2027-01-08"]);
  await page.evaluate(() => (location.hash = "sport")); await btn("Modifier Haut du corps", main).click(); await dialog.getByLabel("Durée").fill("45"); await other("workouts/w", { name: "Haut", minutes: 60, content: "Tractions" }); await btn("Modifier Haut", main).waitFor(); await save();
  assert.deepEqual((await data())["workouts/w"], { name: "Haut", minutes: 45, content: "Tractions" });
});
test("minimum relevé sur un autre appareil : la cible est comparée au nouveau", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn, data, other }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Cible par jour").fill("3100"); await other("settings/meals", { ...settings, kcalMin: 3200, kcalTarget: 3400 }); await see(main, /3\s200 minimum/);
  await btn("Enregistrer", dialog).click(); await told(page, /au moins égale au minimum, 3\s200 kcal/); assert.equal((await data())["settings/meals"].kcalTarget, 3400);
});
test("barre du bas entière sur un très petit écran", { width: 320, db: db0 }, async ({ page }) => {
  for (const tab of ["aujourdhui", "semaine", "repas", "sport", "taches"]) {
    await page.evaluate(h => (location.hash = h), tab); await page.locator(`nav a[href='#${tab}'][aria-current]`).waitFor();
    const nav = await page.locator("nav").boundingBox(), links = await page.locator("nav a").evaluateAll(l => l.map(e => e.getBoundingClientRect().toJSON()));
    assert.ok(nav.x >= 4 && nav.x + nav.width <= 316, `${tab} : barre de ${nav.x} à ${nav.x + nav.width}`); assert.ok(links.every(l => l.width >= 44 && l.height >= 44 && l.x >= nav.x && l.right <= nav.x + nav.width), tab);
    if (tab === "semaine") await page.screenshot({ path: "tests/captures/barre-320.png" });
  }
});
test("critères incomplets : les écrans s'ouvrent, et on peut les remplir", { hash: "#reglages", db: { ...weekDocs(), ...slow, "settings/meals": { criteria: "Sans porc" } } }, async ({ page, main, dialog, btn }) => {
  await see(main, "Sans porc"); assert.equal(await main.getByText(/undefined|NaN/).count(), 0); await btn("Modifier", main).click(); assert.equal(await dialog.getByLabel("Mes critères").inputValue(), "Sans porc"); await btn("Annuler", dialog).click();
  await page.evaluate(() => (location.hash = "repas")); await see(main, "Énergie par jour"); assert.equal(await main.getByText(/undefined|NaN/).count(), 0);
});
test("matériel vide refusé", { hash: "#reglages", db: slow }, async ({ page, main, dialog, btn, data }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Matériel").fill(" , "); await btn("Enregistrer", dialog).click(); await told(page, "Indique au moins un appareil de cuisine."); assert.deepEqual((await data())["settings/meals"].equipment, ["four"]);
});
test("message affiché avant une fenêtre : il n'y entre pas", { hash: "#reglages", db: slow, courses: () => {} }, async ({ page, main, dialog, btn }) => {
  const note = page.locator("#toast"); await btn("Actualiser", main).click(); await see(note, "Cours actualisés."); await btn("Noter mon poids", main).click(); await dialog.waitFor(); assert.equal(await note.textContent(), "");
  await dialog.getByLabel("Poids").fill("7"); await btn("Enregistrer", dialog).click(); await told(page, "Vérifie le poids saisi.");
});
test("date d'une nouvelle tâche : champ reconnaissable au doigt, même vide", { hash: "#taches", touch: true, db: { "tasks/a": task("Dossier") } }, async ({ page, main, kind }) => {
  await see(main, "Dossier"); const due = page.getByLabel("Date, facultative"), sign = page.locator("#quick .icon"); await sign.waitFor();
  const [field, icon, padding] = [await due.boundingBox(), await sign.boundingBox(), await due.evaluate(e => parseFloat(getComputedStyle(e).paddingLeft))];
  assert.ok(icon.x > field.x && icon.y > field.y && icon.y + icon.height < field.y + field.height && icon.x + icon.width <= field.x + padding, "dessin dans la marge du champ");
  await page.touchscreen.tap(icon.x + 12, icon.y + 12); assert.equal(await due.evaluate(e => e === document.activeElement), true); await page.screenshot({ path: `tests/captures/date-tache-${kind}.png` });
});
test("date d'une nouvelle tâche : pas de dessin en plus à la souris", { hash: "#taches", db: { "tasks/a": task("Dossier") } }, async ({ page, main }) => {
  await see(main, "Dossier"); assert.equal(await page.locator("#quick .icon").isVisible(), false);
});
test("date illisible : enregistrer sans y toucher l'efface", { hash: "#taches", db: { "tasks/a": task("Vieille erreur", { due: "2027-02-31" }) } }, async ({ page, main, dialog, btn, data }) => {
  await btn("Modifier « Vieille erreur »", main).click(); const due = dialog.getByLabel("Date, facultative");
  if (await due.evaluate(e => e.value)) { await btn("Enregistrer", dialog).click(); await told(page, "Vérifie la date saisie."); await due.fill(""); } // ce navigateur l'affiche telle quelle
  await btn("Enregistrer", dialog).click(); await dialog.waitFor({ state: "detached" });
  await see(main, "Sans date"); assert.equal((await data())["tasks/a"].due, null);
});
test("connexions coupées par le serveur : chaque demande repart d'elle-même, sans rien signaler", { hash: "#reglages", login: false, password: PASSWORD, courses: async db => db.write([{ type: "put", path: "status/courses", data: { readAt: NOW, error: null } }]) }, async ({ page, main, btn, state, ctx, refresh }) => {
  const asked = {}, said = []; await main.getByLabel("Mot de passe").waitFor(); await page.exposeFunction("say", text => { said.push(text); });
  await ctx.route("**/api/**", r => { const { pathname } = new URL(r.request().url()); asked[pathname] = (asked[pathname] ?? 0) + 1; return asked[pathname] % 2 ? r.abort("connectionreset") : r.continue(); }); // une sur deux
  await page.evaluate(() => { for (const id of ["status", "toast"]) { const e = document.getElementById(id); new MutationObserver(() => say(e.textContent)).observe(e, { childList: true, characterData: true, subtree: true }); } });
  await signIn(main, PASSWORD); await see(state, "À jour"); await btn("Actualiser", main).click(); await see(main, "Cours lus à 08:00"); await told(page, "Cours actualisés."); await refresh(); await until(() => asked["/api/sync"] >= 6, "trois synchronisations"); await see(state, "À jour");
  await btn("Se déconnecter", main).click(); await main.getByLabel("Mot de passe").waitFor();
  assert.deepEqual([asked["/api/login"], asked["/api/courses"], asked["/api/logout"]], [2, 2, 2]); assert.deepEqual(said.filter(t => /Hors ligne|réseau|injoignable/.test(t)), []);
});
test("gluten et lactose : un plat possible le week-end, ou aucun", { hash: "#reglages", db: { "settings/meals": settings } }, async ({ main, dialog, btn, data }) => {
  const choice = dialog.getByLabel("Un plat avec gluten ou lactose possible le week-end"), stored = async () => (await data())["settings/meals"].toleranceMax;
  await see(main, "Un plat le week-end"); await btn("Modifier", main).click(); assert.equal(await choice.isChecked(), true);
  await choice.uncheck(); await btn("Enregistrer", dialog).click(); await see(main, "Aucun plat à la maison"); await until(async () => (await stored()) === 0, "aucun plat enregistré");
  await btn("Modifier", main).click(); assert.equal(await choice.isChecked(), false); await choice.check(); await btn("Enregistrer", dialog).click(); await see(main, "Un plat le week-end"); await until(async () => (await stored()) === 1, "un plat enregistré");
});
test("plat avec gluten un jour de CROUS : signalé dans les menus", { hash: "#repas", db: { ...db0, "meals/2027-01-05_soir": meal("2027-01-05", "soir", { title: "Pâtes au thon", ingredients: [{ name: "Pâtes de blé", qty: 140, unit: "g", aisle: "Épicerie" }] }) } }, async ({ main }) => {
  await main.getByText("à vérifier dans ces menus").click(); await see(main, "mardi 5 janvier : « Pâtes au thon » contient du gluten, un jour de CROUS.");
});
test("dessin d'un cours : entier dans sa vignette, même dans un bloc haut ou court", { hash: "#semaine", width: 1500, events: ["Anglais", "POO", "Projet S5", "Bases de données", "Réseaux"].map((name, i) => event("c" + i, { summary: `TD - GI2 INFO ${name} GP1`, start: { dateTime: `2027-01-0${4 + i}T07:00:00Z` }, end: { dateTime: `2027-01-0${4 + i}T${["11:00", "07:30", "08:00", "09:00", "11:00"][i]}:00Z` } })) }, async ({ page, main }) => {
  await page.getByRole("button", { name: "5 jours" }).click(); await see(main, "Anglais");
  const cut = await main.locator(".block.cours .thumb").evaluateAll(list => list.map(t => { const r = t.getBoundingClientRect(); return [...t.querySelectorAll("svg > :not(defs):not([opacity='.05']):not([opacity='0.05'])")].filter(e => { const b = e.getBoundingClientRect(); return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1; }).length; }));
  assert.deepEqual(cut, [0, 0, 0, 0, 0]);
});
const LONG = "Programmation orientée objet, algorithmes et structures de données avancées", lesson = (i, end, name = LONG) => event("l" + i, { summary: `TD - GI2 INFO ${name} GP1`, location: i % 2 ? "E317 (Amphi)" : "E317", start: { dateTime: `2027-01-0${4 + i}T07:00:00Z` }, end: { dateTime: `2027-01-0${4 + i}T${end}:00Z` } });
for (const [width, name] of [[375, "5 jours"], [375, "7 jours"], [1000, "7 jours"]]) test(`nom de cours trop long : coupé entre deux lignes, la salle reste visible, ${name} à ${width} px`, { hash: "#semaine", width, events: [lesson(0, "07:30"), lesson(1, "08:00"), lesson(2, "08:30"), lesson(3, "09:00"), lesson(4, "10:00", "Anglais")] }, async ({ page, main }) => {
  await page.getByRole("button", { name }).click(); await see(main, "Anglais");
  const list = await main.locator(".block.cours").evaluateAll(all => all.map(e => { const number = i => { const range = document.createRange(); range.setStart(i.firstChild, 0); range.setEnd(i.firstChild, 4); return range.getBoundingClientRect().right; }; const r = e.getBoundingClientRect(), i = e.querySelector(".info"), q = i.getBoundingClientRect(), b = e.querySelector("b"), lines = b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight);
    return { room: q.height > 9 && q.width > 20 && number(i) <= q.right + .5 && q.bottom <= r.bottom && q.right <= r.right, lines, whole: Math.abs(lines - Math.round(lines)) < .06 && lines > .9 }; }));
  assert.equal(list.length, 5); for (const [i, b] of list.entries()) assert.ok(b.room && b.whole, `${i} ${JSON.stringify(b)}`);
});
test("tâches sur téléphone : la date reste dans son cadre, même agrandie par l'appareil", { hash: "#taches", width: 375 }, async ({ page }) => {
  const due = page.locator("#quick-due"), box = l => l.boundingBox(); await due.waitFor();
  assert.equal(await due.evaluate(e => getComputedStyle(e).appearance), "none");
  await page.addStyleTag({ content: "#quick-due{width:calc(100% + 40px)!important}" });
  const frame = page.locator("#quick [data-icon]"), [f, b] = [await box(frame), await box(page.getByRole("button", { name: "Ajouter" }))];
  assert.ok(f.x + f.width <= b.x && f.height >= 44 && Math.abs(f.y - b.y) < 1, JSON.stringify([f, b]));
  assert.notEqual(await frame.evaluate(e => getComputedStyle(e).overflowX), "visible");
});
const english = event("e", { start: { dateTime: "2027-01-07T09:00:00Z" }, end: { dateTime: "2027-01-07T11:00:00Z" } }), maths = event("m", { summary: "CM - GI2 INFO Maths", start: { dateTime: "2027-01-05T08:00:00Z" }, end: { dateTime: "2027-01-05T10:00:00Z" } });
const taskOf = async (data, title) => Object.values(await data()).find(d => d.title === title);
test("tâche avec cours et durée : créneaux placés avant la date, visibles dans la semaine", { hash: "#taches", events: [english, maths] }, async ({ page, main, dialog, btn, data, other }) => {
  await data(); await page.getByLabel("Nouvelle tâche").fill("Préparer l'oral"); await page.getByLabel("Cours, facultatif").selectOption("Anglais"); await page.getByLabel("Temps à prévoir").selectOption("120"); await page.locator("#quick-due").fill("2027-01-07"); await btn("Ajouter").click();
  await see(main, /Anglais · 0 sur 2 · prochain mar\. 5 janv\. à 1\d:\d\d/); const t = await taskOf(data, "Préparer l'oral"), parts = Object.values(t.parts);
  assert.equal(t.course, "Anglais"); assert.deepEqual(parts.map(p => p.date).sort(), ["2027-01-05", "2027-01-06"]); assert.ok(parts.find(p => p.date === "2027-01-05").time >= "11:15");
  assert.equal(await page.getByLabel("Temps à prévoir").inputValue(), ""); await page.evaluate(() => (location.hash = "semaine")); await btn("5 jours", main).click(); assert.equal(await main.locator(".block.tache").count(), 2);
  await main.locator(".block.tache").first().click(); await see(dialog, /Créneau 1 sur 2/); await btn("C'est fait", dialog).click(); await dialog.waitFor({ state: "detached" });
  await main.locator(".block.tache").nth(1).click(); await btn("C'est fait", dialog).click(); await until(async () => (await taskOf(data, "Préparer l'oral")).done, "tâche finie avec son dernier créneau");
});
test("tâche sans durée : rien n'est placé", { hash: "#taches" }, async ({ page, main, data, btn }) => {
  await page.getByLabel("Nouvelle tâche").fill("Acheter un stylo"); await btn("Ajouter").click(); await see(main, "Acheter un stylo"); const t = await taskOf(data, "Acheter un stylo"); assert.equal(t.minutes, null); assert.equal(t.parts, undefined); assert.equal(t.course, null);
});
const planned = { title: "Réviser", due: "2027-01-08", course: "Anglais", done: false, createdAt: 1, minutes: 60, parts: { 1: { minutes: 60, done: false, date: "2027-01-06", time: "10:00" } } };
test("créneau déplacé à la main : gardé là, même sur un cours, avec un avertissement", { hash: "#semaine", db: { "tasks/r": planned }, events: [english] }, async ({ page, main, dialog, btn, data, refresh }) => {
  await btn("5 jours", main).click(); await main.locator(".block.tache").click(); await btn("Déplacer", dialog).click(); await dialog.getByLabel("Jour").fill("2027-01-07"); await dialog.getByLabel("Heure").fill("10:30"); await btn("Enregistrer", dialog).click();
  await until(async () => (await data())["tasks/r"].parts[1].time === "10:30", "déplacé"); await refresh(); await refresh(); const { 1: p } = (await data())["tasks/r"].parts; assert.deepEqual([p.date, p.time, p.pinned], ["2027-01-07", "10:30", true]);
  await page.setViewportSize({ width: 1300, height: 900 }); await see(main, "Chevauche : Anglais");
});
test("cours ajouté sur un créneau : replacé tout seul, et dit", { hash: "#taches", db: { "tasks/r": planned } }, async ({ page, main, data, server, refresh }) => {
  await see(main, /mer\. 6 janv\. à 10:00/); server.db.write([{ type: "put", path: "courses/2027-01-04", data: { courses: [parseCourse(event("n", { start: { dateTime: "2027-01-06T08:30:00Z" }, end: { dateTime: "2027-01-06T11:00:00Z" } }))] } }]); await refresh();
  await told(page, "1 créneau de travail replacé dans ton emploi du temps."); await until(async () => { const p = (await data())["tasks/r"].parts[1]; return p.date && `${p.date}${p.time}` !== "2027-01-0610:00"; }, "replacé");
});
test("hors ligne : un créneau manqué attend le serveur avant de bouger", { hash: "#taches", db: { "tasks/r": planned } }, async ({ page, main, ctx, refresh, state, data }) => {
  await see(main, /10:00/); await ctx.setOffline(true); await page.clock.setFixedTime(new Date("2027-01-07T07:00:00Z")); await refresh(); await see(state, /Hors ligne/); await see(main, /mer\. 6 janv\. à 10:00/);
  await ctx.setOffline(false); await refresh(); await until(async () => (await data())["tasks/r"].parts[1].date >= "2027-01-07", "replacé");
});
test("tâches triées par cours, choix gardé", { hash: "#taches", db: { "tasks/r": planned, "tasks/m": { title: "Exercices", due: null, course: "Maths", done: false, createdAt: 2 }, "tasks/x": { title: "Courrier", due: null, done: false, createdAt: 3 } } }, async ({ page, main, btn }) => {
  const heads = () => main.locator("h2").allInnerTexts(); await see(main, "À venir"); await btn("Par cours", main).click(); await see(main, "Sans cours"); assert.deepEqual(await heads(), ["Anglais", "Maths", "Sans cours"]);
  await page.reload(); await see(main, "Sans cours"); await btn("Par date", main).click(); await see(main, "À venir"); assert.deepEqual(await heads(), ["À venir", "Sans date"]);
});
test("tâche modifiée : durée, cours et date, l'ancien travail fait est gardé", { hash: "#taches", db: { "tasks/r": { ...planned, minutes: 120, parts: { 1: { minutes: 60, done: true, date: "2027-01-04", time: "10:00" }, 2: { minutes: 60, done: false, date: "2027-01-06", time: "10:00" } } } }, events: [english, maths] }, async ({ main, dialog, btn, data }) => {
  await btn(/Modifier « Réviser »/, main).click(); await dialog.getByLabel("Temps à prévoir").selectOption("180"); await dialog.getByLabel("Cours, facultatif").selectOption("Maths"); await btn("Enregistrer", dialog).click(); await see(main, /Maths · 1 sur 3/);
  const t = (await data())["tasks/r"], parts = Object.values(t.parts).filter(Boolean); assert.deepEqual([t.course, t.minutes, parts.length, parts.filter(p => p.done).length, parts.every(p => p.date)], ["Maths", 180, 3, 1, true]);
  await btn(/Modifier « Réviser »/, main).click(); await dialog.getByLabel("Temps à prévoir").selectOption(""); await btn("Enregistrer", dialog).click(); await until(async () => (await data())["tasks/r"].minutes === null, "sans durée"); assert.equal(await main.getByText(/ sur /).count(), 0);
});
test("tâche ajoutée depuis un cours, retrouvée dans ce cours", { hash: "#semaine", events: [english] }, async ({ main, dialog, btn, data }) => {
  await btn("5 jours", main).click(); await btn(/Anglais/, main).click(); await btn("Ajouter une tâche", dialog).click(); await dialog.getByLabel("Tâche", { exact: true }).fill("Lire le texte"); assert.equal(await dialog.getByLabel("Date, facultative").inputValue(), "2027-01-07"); await btn("Enregistrer", dialog).click();
  await dialog.waitFor({ state: "detached" }); const t = await taskOf(data, "Lire le texte"); assert.deepEqual([t.course, t.due], ["Anglais", "2027-01-07"]); await btn(/Anglais/, main).click(); await see(dialog, "Lire le texte");
});
test("plus de place avant la date : dit sur la tâche", { hash: "#taches", events: [event("j", { start: { dateTime: "2027-01-05T07:00:00Z" }, end: { dateTime: "2027-01-05T21:00:00Z" } })] }, async ({ page, main, btn }) => {
  await see(page.locator("#status"), /À jour/); await page.getByLabel("Nouvelle tâche").fill("Urgent"); await page.getByLabel("Temps à prévoir").selectOption("60"); await page.locator("#quick-due").fill("2027-01-05"); await btn("Ajouter").click(); await see(main, /1 créneau sans place/);
});
const withSpares = { ...db0, "spares/a": spare("a", { title: "Riz sauté au poulet" }), "spares/b": spare("b", { title: "Curry de pois chiches", kcal: 90 }), "spares/c": spare("c", { slot: "matin", title: "Shake fraise" }) };
const openSpares = async ({ main, dialog, btn }, dish = /soir2027-01-06/) => { await btn(dish, main).click(); await btn("Changer ce plat", dialog).click(); await see(dialog, /À la place de/); };
test("changer un plat : choix hors ligne, retrouvé sur le serveur, courses à jour et coches gardées", { hash: "#repas", db: { ...withSpares, "groceries/2027-01-04": { checked: { "riz-g": 1000 } } } }, async t => {
  const { page, main, dialog, btn, data, ctx, refresh, state } = t; await see(main, "soir2027-01-06"); await ctx.setOffline(true); await openSpares(t);
  await btn(/Riz sauté au poulet.*20 min.*1.050 kcal/, dialog).waitFor(); assert.equal(await dialog.getByText("Shake fraise").count(), 0);
  await btn(/Riz sauté/, dialog).click(); await see(dialog, "150 g"); await see(dialog, "Cuire le riz."); await see(main, "soir2027-01-06");
  await btn("Choisir ce plat", dialog).click(); await dialog.waitFor({ state: "detached" }); await see(main, "Riz sauté au poulet"); assert.equal(await main.getByText("soir2027-01-06").count(), 0);
  await see(state, "Hors ligne, 1 modification en attente"); await ctx.setOffline(false); await refresh();
  await until(async () => (await data())["meals/2027-01-06_soir"].title === "Riz sauté au poulet", "plat changé"); const all = await data(); assert.equal(all["spares/a"], undefined); assert.ok(all["spares/b"]);
  await page.evaluate(() => (location.hash = "courses")); await see(main, /2,35 kg/); await see(main, /déjà 1 kg/);
});
test("changer un plat : retour à la recette, puis avertissement sous le minimum de calories", { hash: "#repas", db: withSpares }, async t => {
  const { main, dialog, btn, data } = t; await openSpares(t); await btn("Retour", dialog).click(); await see(dialog, "Déplacer vers"); await btn("Changer ce plat", dialog).click();
  await btn(/Curry/, dialog).click(); await see(dialog, /Mercredi 6 janvier passerait à 2.490 kcal, sous ton minimum de 2.500\./);
  await btn("Voir les autres", dialog).click(); await btn(/Riz sauté/, dialog).click(); assert.equal(await dialog.getByText(/passerait/).count(), 0);
  await btn("Fermer", dialog).click(); assert.equal((await data())["meals/2027-01-06_soir"].title, "soir2027-01-06");
});
test("changer un plat en double : les deux repas, annoncés avant", { hash: "#repas", db: { ...withSpares, "meals/2027-01-08_soir": meal("2027-01-08", "soir", { batchOf: "2027-01-06_soir", ingredients: [] }) } }, async t => {
  const { dialog, btn, data } = t; await openSpares(t, /soir2027-01-08/); await btn(/Riz sauté/, dialog).click(); await see(dialog, /Le repas du mercredi 6 janvier change aussi/); await see(dialog, "300 g");
  await btn("Choisir ce plat", dialog).click(); await until(async () => (await data())["meals/2027-01-08_soir"].title === "Riz sauté au poulet", "reste changé"); assert.equal((await data())["meals/2027-01-06_soir"].ingredients[0].qty, 300);
});
test("changer un plat : aucun remplaçant, ou repas passé", { hash: "#repas", db: db0 }, async t => {
  const { main, dialog, btn } = t; await openSpares(t); await see(dialog, "Pas de plat de remplacement pour ce repas."); await btn("Retour", dialog).click(); await btn("Fermer", dialog).click();
  await btn(/soir2027-01-04/, main).click(); await see(dialog, "Ingrédients"); assert.equal(await btn("Changer ce plat", dialog).count(), 0);
});
test("plat changé ailleurs pendant le choix : la version de l'autre appareil est gardée", { hash: "#repas", db: withSpares }, async t => {
  const { page, main, dialog, btn, data, other } = t; await openSpares(t); await btn(/Riz sauté/, dialog).click(); await other("meals/2027-01-06_soir", meal("2027-01-06", "soir", { title: "Plat du PC" })); await see(main, "Plat du PC");
  await btn("Choisir ce plat", dialog).click(); await told(page, /changé sur un autre appareil/); assert.equal((await data())["meals/2027-01-06_soir"].title, "Plat du PC"); assert.ok((await data())["spares/a"]);
});
test("remplaçant déjà utilisé ailleurs", { hash: "#repas", db: withSpares }, async t => {
  const { page, main, dialog, btn, data, server, refresh } = t; await openSpares(t); await btn(/Riz sauté/, dialog).click();
  server.db.write([{ type: "remove", path: "spares/a" }, { type: "patch", path: "meals/2027-01-07_soir", data: { title: "Plat du PC" } }]); await refresh(); await see(main, "Plat du PC");
  await btn("Choisir ce plat", dialog).click(); await told(page, /déjà servi/); assert.equal((await data())["meals/2027-01-06_soir"].title, "soir2027-01-06");
});
const LATE = /Les menus de la semaine prochaine ne sont pas arrivés\. Relance la tâche depuis Claude\./;
for (const hash of ["", "#repas"]) test(`menus en retard signalés, écran ${hash || "accueil"}`, { hash, db: db0, now: "2027-01-08T14:00:00Z" }, async ({ main, other }) => {
  await see(main, LATE); await other("meals/2027-01-11_soir", meal("2027-01-11", "soir")); await until(async () => (await main.getByText(LATE).count()) === 0, "alerte retirée");
});
test("menus en retard : pas d'alerte sans critères ni avant l'heure", { db: weekDocs(), now: "2027-01-08T14:00:00Z" }, async ({ main, data }) => { await data(); await see(main, "Ta journée"); assert.equal(await main.getByText(LATE).count(), 0); });
test("menus en retard : pas d'alerte tant que le serveur n'a pas répondu", { db: db0, now: "2027-01-08T14:00:00Z" }, async ({ page, main, ctx, state }) => {
  await see(main, LATE); await page.clock.setFixedTime(new Date("2027-01-09T09:00:00Z")); await ctx.setOffline(true); await page.evaluate(() => { location.hash = "taches"; }); await page.evaluate(() => { location.hash = ""; });
  await see(main, "Ta journée"); assert.equal(await main.getByText(LATE).count(), 0);
});
test("aucune trace de la génération dans l'app", { hash: "#repas", db: { "settings/meals": settings } }, async ({ page, main }) => {
  await see(main, /Pas encore de menus/); assert.equal(await page.getByRole("button", { name: /Générer|Compléter|Changer ce plat/ }).count(), 0);
});

const kinds = (process.env.BROWSERS ?? "chromium").split(","), browsers = Object.fromEntries(await Promise.all(kinds.map(async k => [k, await playwright[k].launch()])));
const jobs = queue.flatMap(args => kinds.map(k => [k, ...args]));
await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await run(...jobs.shift()); }));
await Promise.all(Object.values(browsers).map(b => b.close()));
console.log(failed ? `${failed} échec(s)` : "Interface : tout passe"); process.exit(failed ? 1 : 0);
