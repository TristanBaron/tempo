import assert from "node:assert/strict";
import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { settings as numbers, week, meal } from "./fixtures.mjs";
import { mealId } from "../app/js/meals.js";
const { chromium } = createRequire(import.meta.url)("playwright");

const types = { html: "text/html", js: "text/javascript", css: "text/css" };
const server = http.createServer(async (q, r) => {
  const p = q.url === "/" ? "/index.html" : q.url.split("?")[0];
  try { const b = await readFile(new URL("../app" + p, import.meta.url)); r.writeHead(200, { "content-type": types[p.split(".").pop()] + ";charset=utf-8" }).end(b); }
  catch { r.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const settings = { ...numbers, criteria: "Critères de test", proteinTarget: 100, minutesWeekday: 25, minutesWeekend: 40, budgetMin: 40, budgetMax: 70, equipment: ["four"] };
const event = (id, o = {}) => ({ id, summary: "TD - GI2 INFO Anglais GP1 bis", location: "Salle B204 BAT.A", description: "LEROY Camille",
  start: { dateTime: "2027-01-05T10:00:00Z" }, end: { dateTime: "2027-01-05T11:00:00Z" }, ...o });
const weekDocs = (w = week()) => Object.fromEntries(w.map(m => ["meals/" + mealId(m), m]));

let failed = 0;
const queue = [];
const test = (...args) => queue.push(args);
async function run(name, { db = {}, pages = [[]], no = "", hash = "", width = 390 } = {}, fn) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  await ctx.route(u => !u.href.startsWith(base), r => r.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(4000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2027-01-05T07:00:00Z"));
  await page.goto(base + "style.css");
  await page.evaluate(([d, p, n]) => { localStorage.__db = JSON.stringify(d); localStorage.__pages = JSON.stringify(p); localStorage.__no = n; }, [db, pages, no]);
  await page.addInitScript({ path: new URL("./fake-claude.js", import.meta.url).pathname });
  await page.goto(base + hash);
  const main = page.locator("main"), dialog = page.locator("dialog[open]");
  const btn = (n, scope = page) => scope.getByRole("button", { name: n }).first();
  const data = () => page.evaluate(() => __test.all());
  try { await fn({ page, main, dialog, btn, data }); assert.deepEqual(errors, []); console.log("ok  ", name); }
  catch (e) { failed++; console.log("FAIL", name, "\n    ", String(e.message).split("\n").slice(0, 6).join("\n     ")); }
  await ctx.close();
}
const see = (loc, text) => loc.getByText(text).first().waitFor();
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error("Attendu : " + what); };
const w1 = { "workouts/w": { name: "Haut du corps", minutes: 60, content: "Pompes" } };
const s1 = o => ({ "sessions/s": { workoutId: "w", name: "Haut du corps", date: "2027-01-05", time: "11:30", minutes: 60, weekly: false, doneDates: [], skippedDates: [], ...o } });

test("tâche ajoutée, cochée et retrouvée après rechargement", { hash: "#taches" }, async ({ page, main, data }) => {
  await page.getByLabel("Nouvelle tâche").fill("Rendre le TP <b>"); await page.keyboard.press("Enter");
  await see(main, "Rendre le TP <b>");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "");
  await main.getByRole("checkbox", { name: "Rendre le TP" }).check();
  await until(async () => Object.values(await data())[0].done, "tâche faite");
  await page.reload(); await see(main, "Faites");
  assert.equal(await main.getByRole("checkbox", { name: "Rendre le TP" }).isChecked(), true);
});
test("tâche en retard signalée aujourd'hui", { db: { "tasks/a": { title: "Dossier", due: "2027-01-02", done: false, createdAt: 1 } } }, async ({ main }) => {
  await see(main, "Dossier"); await see(main, /En retard/);
});
test("saisie en cours conservée quand un autre appareil écrit", { hash: "#taches" }, async ({ page, main }) => {
  await page.getByLabel("Nouvelle tâche").pressSequentially("Ache");
  await page.evaluate(() => __test.set("tasks/z", { title: "Depuis le PC", due: null, done: false, createdAt: 2 }));
  await see(main, "Depuis le PC"); await page.keyboard.type("ter");
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "Acheter");
});
test("écriture impossible signalée", { hash: "#taches" }, async ({ page }) => {
  await page.evaluate(() => (__test.failWrites = true));
  await page.getByLabel("Nouvelle tâche").fill("X"); await page.keyboard.press("Enter");
  await see(page.locator("[role=status]"), /enregistr/);
  assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "X");
});
test("stockage indisponible expliqué", { no: "db" }, async ({ main }) => see(main, /données/));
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
test("cours affichés sur plusieurs pages, chevauchement signalé", { db: { ...w1, ...s1() }, pages: [[event("a")], [event("b", { summary: "CM - GI2 INFO Réseaux", start: { dateTime: "2027-01-05T13:00:00Z" }, end: { dateTime: "2027-01-05T14:00:00Z" } })]] }, async ({ page, main }) => {
  for (const t of ["Anglais", "TD", /11:00/, /B204 BAT.A/, /LEROY Camille/, "Réseaux", /Chevauche.*Anglais/]) await see(main, t);
  const call = await page.evaluate(() => __test.calls.find(c => c.tool === "list_events"));
  assert.equal(call.input.calendarId, "c1"); assert.equal(call.input.startTime, "2027-01-04T00:00:00");
});
test("agenda en erreur : le reste fonctionne", { db: { "tasks/a": { title: "Dossier", due: "2027-01-05", done: false, createdAt: 1 } }, no: "mcp" }, async ({ main }) => {
  await see(main, "Dossier"); await see(main, /cours/i);
});
test("semaine : navigation et contenu", { hash: "#semaine", db: { ...weekDocs(), "settings/meals": settings }, pages: [[event("a")]] }, async ({ main, btn }) => {
  await see(main, "Anglais"); await see(main, "soir2027-01-04"); await btn("Semaine suivante").click(); await see(main, /11.*17 janvier/);
});
test("recette consultable", { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ main, dialog, btn }) => {
  await btn(/soir2027-01-05/, main).click(); for (const t of ["Riz", "100 g", "Cuire.", /1.050 kcal/, /40 g de protéines/]) await see(dialog, t);
});
test("repas échangés", { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ main, dialog, btn, data }) => {
  await btn(/soir2027-01-05/, main).click(); await dialog.getByLabel("Déplacer vers").selectOption("2027-01-07");
  await until(async () => (await data())["meals/2027-01-07_soir"].title === "soir2027-01-05", "échange");
  assert.equal((await data())["meals/2027-01-05_soir"].title, "soir2027-01-07");
});
const lentils = { ...meal("2027-01-05", "soir", { title: "Dahl", ingredients: [{ name: "Lentilles", qty: 150, unit: "g", aisle: "Épicerie" }] }) };
test("plat changé : courses recalculées, coches conservées, un seul appel", { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ page, main, dialog, btn, data }) => {
  await main.getByRole("link", { name: "Courses" }).click(); await main.getByRole("checkbox", { name: /Riz/ }).check(); await see(main, "2,3 kg");
  await main.getByRole("link", { name: "Menus" }).click(); await btn(/soir2027-01-05/, main).click();
  await page.evaluate(a => __test.answers.push(a), lentils);
  await btn("Changer ce plat", dialog).dblclick(); await see(main, "Dahl");
  assert.equal(await page.evaluate(() => __test.samples.length), 1);
  assert.match(await page.evaluate(() => __test.samples[0]), /Critères de test/);
  await main.getByRole("link", { name: "Courses" }).click(); await see(main, "Lentilles"); await see(main, "2,2 kg");
  assert.equal(await main.getByRole("checkbox", { name: /Riz/ }).isChecked(), true);
});
test("quantité augmentée après achat : à racheter", { hash: "#courses", db: { ...weekDocs(), "settings/meals": settings, "groceries/2027-01-04": { checked: { "riz-g": 1000 } } } }, async ({ main }) => {
  await see(main, /déjà 1 kg/); assert.equal(await main.getByRole("checkbox", { name: /Riz/ }).isChecked(), false);
});
for (const [name, answer] of [["réponse invalide", { title: "Rien" }], ["shake avec gluten", meal("2027-01-05", "matin", { tolerance: "gluten" })], ["erreur", { code: "rate_limited" }]])
  test(`plat non remplacé : ${name}`, { hash: "#repas", db: { ...weekDocs(), "settings/meals": settings } }, async ({ page, main, dialog, btn, data }) => {
    const before = await data(); await btn(/matin2027-01-05/, main).click(); await page.evaluate(a => __test.answers.push(a), answer);
    await btn("Changer ce plat", dialog).click(); await see(page.locator("[role=status]"), /ancien plat/); assert.deepEqual(await data(), before);
  });
test("plat en double : les deux repas changent", { hash: "#repas", db: { ...weekDocs(week().map(m => (mealId(m) === "2027-01-07_soir" ? { ...m, batchOf: "2027-01-05_soir", ingredients: [] } : m))), "settings/meals": settings } }, async ({ page, main, dialog, btn, data }) => {
  await btn(/soir2027-01-07/, main).click(); await see(dialog, /deux repas/); await page.evaluate(a => __test.answers.push(a), lentils); await btn("Changer ce plat", dialog).click();
  await until(async () => (await data())["meals/2027-01-07_soir"].title === "Dahl", "double changé");
  const d = await data(); assert.equal(d["meals/2027-01-07_soir"].batchOf, "2027-01-05_soir"); assert.equal(d["meals/2027-01-05_soir"].title, "Dahl");
});
test("semaine vide générée", { hash: "#repas", db: { "settings/meals": settings } }, async ({ page, main, btn, data }) => {
  const w = week(); await page.evaluate(a => __test.answers.push(...a), [w.filter(m => m.date < "2027-01-07"), w.filter(m => m.date >= "2027-01-07" && m.date < "2027-01-09"), w.filter(m => m.date >= "2027-01-09")]);
  await btn("Générer la semaine", main).click(); await until(async () => Object.keys(await data()).filter(k => k.startsWith("meals/")).length === 23, "23 repas");
});
test("génération incomplète : rien n'est enregistré", { hash: "#repas", db: { "settings/meals": settings } }, async ({ page, main, btn, data }) => {
  await page.evaluate(a => __test.answers.push(a, a, a), week().slice(0, 3)); await btn("Générer la semaine", main).click();
  await see(page.locator("[role=status]"), /générer/i); assert.equal(Object.keys(await data()).length, 1);
});
test("critères modifiés et conservés", { hash: "#reglages", db: { "settings/meals": settings } }, async ({ page, main, dialog, btn }) => {
  await btn("Modifier", main).click(); await dialog.getByLabel("Mes critères").fill("Sans poisson"); await dialog.getByLabel("Minimum par jour").fill("2600"); await btn("Enregistrer", dialog).click();
  await see(main, "Sans poisson"); await page.reload(); await see(main, "Sans poisson"); await see(main, /2.600/);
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
const full = { ...weekDocs(week().map(m => ({ ...m, title: "Curry de pois chiches, patates douces et riz basmati au lait de coco" }))), "settings/meals": settings, ...w1, ...s1(),
  "tasks/a": { title: "Rendre le compte rendu de programmation C sur Moodle", due: "2027-01-05", done: false, createdAt: 1 }, "tasks/b": { title: "Laver le linge", due: null, done: false, createdAt: 2 } };
await mkdir("tests/captures", { recursive: true });
for (const [width, scheme] of [[360, "light"], [390, "light"], [390, "dark"], [1280, "light"], [1280, "dark"]])
  test(`mise en page ${width} ${scheme}`, { width, db: full, pages: [[event("a"), event("b", { summary: "CM - GI2 INFO Programmation C et Système", start: { dateTime: "2027-01-05T07:00:00Z" }, end: { dateTime: "2027-01-05T08:00:00Z" } })]] }, async ({ page, main }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const h of ["aujourdhui", "semaine", "repas", "courses", "sport", "taches", "reglages"]) {
      await page.evaluate(h => (location.hash = h), h); await page.waitForTimeout(120);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${h} déborde de ${over}px`);
      const small = await page.evaluate(() => [...document.querySelectorAll("button,nav a,input:not([type=checkbox])")].filter(e => e.offsetParent && e.offsetHeight < 44).map(e => e.textContent || e.id)); assert.deepEqual(small, [], h);
      await page.screenshot({ path: `tests/captures/${h}-${width}-${scheme}.png`, fullPage: true });
    }
  });
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(...queue.shift()); }));
await browser.close(); server.close();
console.log(failed ? `${failed} échec(s)` : "Interface : tout passe"); process.exit(failed ? 1 : 0);
