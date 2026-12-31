import { plain, splitPate } from "./allergens.js";
import { AISLES } from "./meals.js";

// Mots qui ne changent pas le produit acheté. « sans » reste : le pain sans gluten est un autre produit.
const IGNORED = new Set("de d du des la le les l au aux a en mur mure frais fraiche bio".split(" "));
const slug = text => plain(splitPate(text))
  .split(/[^a-z0-9]+/).filter(Boolean).map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w)).filter(w => !IGNORED.has(w)).join("-");

export function groceryList(meals) {
  const items = new Map(), aisles = new Map();
  for (const { name, qty, unit, aisle } of meals.flatMap(m => m.ingredients)) {
    const product = slug(name), key = `${product}-${slug(unit)}`;
    if (!aisles.has(product)) aisles.set(product, aisle);
    const item = items.get(key) ?? { key, name, qty: 0, unit, aisle: aisles.get(product) };
    item.qty += qty;
    items.set(key, item);
  }
  return AISLES.map(aisle => ({
    aisle,
    items: [...items.values()].filter(i => i.aisle === aisle).map(({ aisle: _, ...i }) => i).sort((a, b) => a.name.localeCompare(b.name, "fr")),
  })).filter(a => a.items.length);
}

export function formatQty(qty, unit) {
  const n = (v, more = { maximumFractionDigits: 2 }) => v.toLocaleString("fr-FR", more);
  if (unit === "pièce") return n(qty);
  if (Math.round(qty) >= 1000) return `${n(qty / 1000)} ${unit === "g" ? "kg" : "l"}`;
  return `${qty < 10 ? n(qty, { maximumSignificantDigits: 2 }) : n(Math.round(qty))} ${unit}`;
}
