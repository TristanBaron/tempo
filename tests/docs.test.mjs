import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const guide = read("docs/installation.md"), compose = read("deploy/docker-compose.yaml");

test("le guide d'installation contient le fichier Compose à jour", () => {
  const block = guide.match(/^ {3}```yaml\n([\s\S]*?)^ {3}```/m)[1];
  assert.equal(block.replace(/^ {3}/gm, ""), compose);
});
test("chaque repère et chaque variable du fichier Compose a sa ligne dans le guide", () => {
  const listed = new Set([...guide.matchAll(/^ *\| `([A-Z_]+)` \|/gm)].map(m => m[1]));
  const names = new Set(compose.match(/\b[A-Z_]{2,}\b/g)); // rien d'autre n'y est écrit en majuscules
  assert.deepEqual([...names].filter(name => !listed.has(name)), []);
});
test("les messages cités dans le guide sont ceux du code", () => {
  const code = ["server/app.js", "server/auth.js", "server/courses.js", "server/ics.js", "app/js/ui/status.js"].map(read).join("\n");
  for (const message of ["Le serveur refuse cette adresse. PUBLIC_URL doit être exactement ", "Adresse refusée : ", "Aucun mot de passe n'est défini.", "Lien des cours non configuré.", "Lien des cours invalide.", "Calendrier injoignable.", "Lecture du calendrier impossible : code ", "Calendrier illisible : cours répétés non pris en charge."]) {
    assert.ok(guide.includes("« " + message), "absent du guide : " + message);
    assert.ok(code.includes(message), "absent du code : " + message);
  }
});
