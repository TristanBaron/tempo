// Application d'une modification à un document. Le téléphone et le serveur utilisent ce même code.
export const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

function mergeInto(doc, data) {
  const out = { ...doc };
  for (const [key, value] of Object.entries(data)) {
    if (key === "__proto__") continue;
    out[key] = isObject(value) ? mergeInto(isObject(out[key]) ? out[key] : {}, value) : structuredClone(value);
  }
  return out;
}

// Renvoie le nouveau document, ou undefined s'il n'existe pas ou plus.
export function applyItem(doc, { type, data }) {
  switch (type) {
    case "put": return mergeInto({}, data);
    case "merge": return mergeInto(doc ?? {}, data);
    case "patch": return doc && mergeInto(doc, data); // Un élément supprimé ailleurs ne revient pas.
    case "remove": return undefined;
    default: throw new Error("Modification inconnue.");
  }
}

// Applique un lot et renvoie seulement les documents changés. read donne le document actuel d'un chemin.
export function applyOp(read, { items }) {
  const before = new Map(), after = new Map();
  for (const item of items) {
    if (!before.has(item.path)) before.set(item.path, read(item.path));
    const doc = after.has(item.path) ? after.get(item.path) : before.get(item.path);
    after.set(item.path, applyItem(doc, item));
  }
  return new Map([...after].filter(([path, doc]) => JSON.stringify(doc) !== JSON.stringify(before.get(path))));
}
