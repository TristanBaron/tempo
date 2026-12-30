import test from "node:test";
import assert from "node:assert/strict";
import { applyItem, applyOp } from "../app/js/ops.js";

const item = (type, data, path = "tasks/a") => ({ type, path, data });

test("patch et merge fusionnent en profondeur", () => {
  for (const type of ["patch", "merge"]) {
    assert.deepEqual(applyItem({ checked: { a: 1 }, x: 1 }, item(type, { checked: { b: 2 } })), { checked: { a: 1, b: 2 }, x: 1 });
    assert.deepEqual(applyItem({ days: ["a", "b"], due: "x" }, item(type, { days: ["c"], due: null })), { days: ["c"], due: null });
    assert.deepEqual(applyItem({ v: 1 }, item(type, { v: { a: 1 } })), { v: { a: 1 } });
  }
});
test("document absent : patch ne le ressuscite pas, merge et put le créent", () => {
  assert.equal(applyItem(undefined, item("patch", { done: true })), undefined);
  assert.deepEqual(applyItem(undefined, item("merge", { a: { b: 1 } })), { a: { b: 1 } });
  assert.deepEqual(applyItem(undefined, item("put", { a: 1 })), { a: 1 });
});
test("put remplace tout, remove supprime", () => {
  assert.deepEqual(applyItem({ a: 1, b: 2 }, item("put", { b: 3 })), { b: 3 });
  assert.equal(applyItem({ a: 1 }, item("remove")), undefined);
  assert.equal(applyItem(undefined, item("remove")), undefined);
});
test("les objets reçus ne sont ni modifiés ni partagés", () => {
  const doc = { checked: { a: 1 } }, data = { checked: { b: { c: 1 } } };
  for (const type of ["patch", "merge", "put"]) {
    const next = applyItem(doc, item(type, data));
    next.checked.b.c = 9; next.checked.z = 1;
    assert.deepEqual([doc, data], [{ checked: { a: 1 } }, { checked: { b: { c: 1 } } }]);
  }
});
test("une clé __proto__ ne touche à rien", () => {
  const next = applyItem({ a: 1 }, item("merge", JSON.parse('{"__proto__":{"admin":true},"b":2}')));
  assert.equal(next.admin, undefined);
  assert.deepEqual(next, { a: 1, b: 2 });
});
test("un lot : chaque élément voit le résultat des précédents", () => {
  const docs = { "tasks/a": { n: 1 }, "tasks/b": { n: 2 } };
  const changed = applyOp(p => docs[p], { id: "1", items: [
    item("patch", { m: 1 }), item("patch", { n: 5 }), item("remove", undefined, "tasks/b"), item("patch", { n: 9 }, "tasks/b"), item("patch", { n: 1 }, "tasks/zz"),
  ] });
  assert.deepEqual([...changed], [["tasks/a", { n: 5, m: 1 }], ["tasks/b", undefined]]);
  assert.deepEqual(docs, { "tasks/a": { n: 1 }, "tasks/b": { n: 2 } });
});
test("un lot sans effet ne signale aucun changement", () => {
  const changed = applyOp(() => ({ n: 1 }), { id: "1", items: [item("patch", { n: 1 }), item("put", { n: 1 }, "tasks/b")] });
  assert.equal(changed.size, 0);
});
