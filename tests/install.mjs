// App installée : ouverture sans serveur et mises à jour. BROWSERS=chromium,webkit pour choisir.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as playwright from "playwright";
import { loadFiles } from "../server/static.js";
import { limited, site, startServer } from "./harness.mjs";

// La même app avec une page modifiée.
const dir = mkdtempSync(join(tmpdir(), "tempo-"));
cpSync(fileURLToPath(new URL("../app", import.meta.url)), dir, { recursive: true });
writeFileSync(join(dir, "index.html"), readFileSync(join(dir, "index.html"), "utf8").replace("<head>", '<head><meta name="essai" content="2">'));
const next = loadFiles(dir);

const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error("Attendu : " + what); };

async function run(kind, at) {
  const server = await startServer({ docs: { "tasks/a": { title: "Dossier", due: null, done: false, createdAt: 1 } } });
  const browser = await playwright[kind].launch();
  try {
    const context = await browser.newContext(); await context.addCookies([server.cookie]);
    const errors = [], elsewhere = [];
    const open = async (hash = "") => {
      const page = await context.newPage(); page.setDefaultTimeout(5000);
      page.on("pageerror", e => errors.push(e.message)); page.on("request", r => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(server.url)) elsewhere.push(r.url()); });
      await page.goto(server.url + "/" + hash); return page;
    };
    const version = page => page.evaluate(() => document.querySelector("meta[name=essai]")?.content ?? "1");
    const caches = page => page.evaluate(async () => { const out = {}; for (const k of await window.caches.keys()) out[k] = (await (await window.caches.open(k)).keys()).map(r => new URL(r.url).pathname); return out; });

    // Une visite, puis plus de serveur.
    at("Une visite, puis plus de serveur");
    let page = await open("#taches"); await page.getByText("Dossier").waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    server.stop(true);
    await page.reload(); await page.getByText("Dossier").waitFor(); await page.getByText("Hors ligne").waitFor();
    assert.equal(await page.locator("nav svg.icon").count(), 5);
    assert.equal(await page.evaluate(() => document.fonts.load('16px "Google Sans"').then(f => f.length > 0)), true);
    await page.getByLabel("Nouvelle tâche").fill("Sans réseau"); await page.keyboard.press("Enter"); await page.getByText("Hors ligne, 1 modification en attente").waitFor();
    await page.close();
    page = await open("#taches"); await page.getByText("Sans réseau").waitFor(); await page.getByText("Hors ligne, 1 modification en attente").waitFor();

    // Retour du serveur : la tâche part.
    at("Retour du serveur");
    server.stop(false); await page.evaluate(() => dispatchEvent(new Event("online"))); await page.getByText("À jour,").waitFor();
    assert.deepEqual(server.db.list("tasks").map(t => t.title).sort(), ["Dossier", "Sans réseau"]);
    const [name, ...others] = Object.keys(await caches(page)); assert.deepEqual([name, others], ["tempo-" + site.version, []]);
    assert.deepEqual((await caches(page))[name].filter(p => p.startsWith("/api")), []);

    const update = p => p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update().catch(() => {}); });
    const waiting = p => p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
    // Serveur en cours de mise à jour, fichiers de deux versions : rien n'est installé.
    at("Serveur en cours de mise à jour, fichiers de deux versions");
    server.use({ ...site, files: new Map([...site.files, ["/sw.js", next.files.get("/sw.js")]]) });
    await update(page); await page.waitForTimeout(600); assert.equal(await waiting(page), false);

    // Mise à jour complète : prête en arrière-plan, sans toucher à la page ouverte.
    at("Mise à jour complète");
    server.use(next); await page.getByLabel("Nouvelle tâche").fill("En cours de saisie"); await update(page);
    await until(() => waiting(page), "nouvelle version prête"); await page.waitForTimeout(200);
    assert.equal(await version(page), "1"); assert.equal(await page.getByLabel("Nouvelle tâche").inputValue(), "En cours de saisie");
    await page.close();
    await until(async () => { page = await open("#taches"); if ((await version(page)) === "2") return true; await page.close(); await new Promise(r => setTimeout(r, 100)); }, "nouvelle version après fermeture");
    await page.getByText("Sans réseau").waitFor(); await until(async () => Object.keys(await caches(page)).join() === "tempo-" + next.version, "ancienne version effacée");
    server.stop(true); await page.reload(); assert.equal(await version(page), "2"); await page.getByText("Sans réseau").waitFor();

    assert.deepEqual([errors, elsewhere], [[], []]);
    console.log(`App installée (${kind}) : tout passe`);
  } finally { await browser.close(); server.close(); }
}
try { await Promise.all((process.env.BROWSERS ?? "chromium").split(",").map(kind => limited(kind, at => run(kind, at)))); } finally { rmSync(dir, { recursive: true }); }
