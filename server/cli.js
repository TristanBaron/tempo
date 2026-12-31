// Commandes à lancer dans le conteneur : node server/cli.js <commande>
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { setPassword } from "./auth.js";
import { listCopies, prepareRestore } from "./backup.js";
import { dataDir, openData } from "./data.js";

const copies = () => listCopies(dataDir).map(f => "  " + f).join("\n") || "  aucune pour l'instant";

// Pose des questions sans afficher les réponses.
async function askHidden(questions) {
  const silent = new Writable({ write: (chunk, encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: !!process.stdin.isTTY });
  lines.on("SIGINT", () => lines.close());
  const reader = lines[Symbol.asyncIterator](), answers = [];
  for (const question of questions) {
    process.stdout.write(question);
    const { value, done } = await reader.next();
    process.stdout.write("\n");
    if (done) throw new Error("Commande annulée.");
    answers.push(value);
  }
  lines.close();
  return answers;
}

const commands = {
  async "mot-de-passe"() {
    const [password, again] = await askHidden(["Nouveau mot de passe (12 caractères au moins, rien ne s'affiche) : ", "Encore une fois : "]);
    if (password !== again) throw new Error("Les deux mots de passe sont différents. Rien n'a changé.");
    const db = openData();
    try { await setPassword(db, password); } finally { db.close(); }
    console.log("Mot de passe enregistré. Tous les appareils sont déconnectés.");
  },
  sauvegardes() { console.log("Copies disponibles :\n" + copies()); },
  restaurer(name) {
    if (!name) throw new Error("Indique la copie : node server/cli.js restaurer <fichier>\nCopies disponibles :\n" + copies());
    prepareRestore(dataDir, name);
    console.log(`Copie prête : ${name}. Redémarre l'app pour l'appliquer. D'ici là, rien ne change.`);
  },
};

const [name, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(commands, name ?? "")) throw new Error("Commandes : " + Object.keys(commands).join(", "));
  await commands[name](...args);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
