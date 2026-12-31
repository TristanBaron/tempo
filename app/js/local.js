// Copie des données gardée sur l'appareil : documents reçus, modifications en attente et repères de synchronisation.
const NAME = "tempo";

const request = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

function connect() {
  return new Promise((ok, no) => {
    // Certains navigateurs ne répondent parfois jamais : mieux vaut alors se passer de copie locale.
    const slow = setTimeout(() => no(new Error("Stockage local sans réponse.")), 5000);
    const opening = indexedDB.open(NAME, 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore("docs", { keyPath: "path" });
      opening.result.createObjectStore("ops", { autoIncrement: true }); // La clé garde l'ordre d'arrivée.
      opening.result.createObjectStore("meta");
    };
    opening.onerror = () => { clearTimeout(slow); no(opening.error); };
    opening.onsuccess = () => {
      clearTimeout(slow);
      opening.result.onversionchange = () => opening.result.close();
      ok(opening.result);
    };
  });
}

// Partagée entre les onglets du même navigateur.
export async function openLocal() {
  let db = await connect();
  const channel = globalThis.BroadcastChannel && new BroadcastChannel(NAME);

  // Tout ce que fait work est enregistré ensemble ou pas du tout.
  async function transaction(mode, work) {
    const start = () => db.transaction(["docs", "ops", "meta"], mode, { durability: "strict" });
    let tx;
    try { tx = start(); }
    catch { db = await connect(); tx = start(); } // Le navigateur peut couper la connexion en arrière-plan.
    const done = new Promise((ok, no) => {
      tx.oncomplete = ok;
      // Pas onerror : il arrive avant, quand tx.error ne dit pas encore si le stockage est plein.
      tx.onabort = () => no(tx.error ?? new Error("Enregistrement local interrompu."));
    });
    const [result] = await Promise.all([work(tx.objectStore("docs"), tx.objectStore("ops"), tx.objectStore("meta")), done]);
    return result;
  }

  return {
    load: () => transaction("readonly", async (docs, ops, meta) => {
      const [d, o, m] = await Promise.all([request(docs.getAll()), request(ops.getAll()), request(meta.get("sync"))]);
      return { docs: new Map(d.map(x => [x.path, x.data])), ops: o, meta: m ?? {} };
    }),
    addOp: op => transaction("readwrite", (docs, ops) => { ops.add(op); }),
    commit: ({ docs: changed, doneIds, meta: next, reset }) => transaction("readwrite", (docs, ops, meta) => {
      if (reset) docs.clear();
      for (const { path, data } of changed) if (data) docs.put({ path, data }); else docs.delete(path);
      const done = new Set(doneIds);
      if (done.size) ops.openCursor().onsuccess = e => {
        const cursor = e.target.result;
        if (!cursor) return;
        if (done.has(cursor.value.id)) cursor.delete();
        cursor.continue();
      };
      meta.put(next, "sync");
    }),
    clear: () => transaction("readwrite", (...stores) => { for (const s of stores) s.clear(); }),
    // Un seul onglet à la fois.
    exclusive: work => (navigator.locks ? navigator.locks.request(NAME + "-sync", work) : work()),
    tell: message => channel?.postMessage(message),
    onTold: listener => { if (channel) channel.onmessage = e => listener(e.data); },
  };
}

// Même interface sans rien garder après la visite : pour les tests, et si le navigateur refuse IndexedDB.
export function memoryLocal() {
  let docs = new Map(), ops = [], meta = {}, last = Promise.resolve();
  return {
    load: async () => ({ docs: new Map(docs), ops: [...ops], meta }),
    async addOp(op) { ops.push(op); },
    async commit({ docs: changed, doneIds, meta: next, reset }) {
      if (reset) docs = new Map();
      for (const { path, data } of changed) if (data) docs.set(path, data); else docs.delete(path);
      ops = ops.filter(o => !doneIds.includes(o.id));
      meta = next;
    },
    async clear() { docs = new Map(); ops = []; meta = {}; },
    exclusive: work => (last = last.catch(() => {}).then(work)),
    tell() {},
    onTold() {},
  };
}
