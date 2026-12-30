import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("le guide d'installation contient le fichier Compose à jour", () => {
  const block = read("docs/installation.md").match(/^ {3}```yaml\n([\s\S]*?)^ {3}```/m)[1];
  assert.equal(block.replace(/^ {3}/gm, ""), read("deploy/docker-compose.yaml"));
});
