import { AISLES } from "./meals.js";

const slug = text => text.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .split(/[^a-z0-9]+/).filter(Boolean).map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w)).join("-");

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
  const n = v => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  if (unit === "pièce") return n(qty);
  if (qty >= 1000) return `${n(qty / 1000)} ${unit === "g" ? "kg" : "l"}`;
  return `${n(Math.round(qty))} ${unit}`;
}
