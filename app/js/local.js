// Copie des données gardée sur l'appareil : documents reçus, modifications en attente et repères de synchronisation.
const NAME = "tempo";

const request = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

function connect() {
  return new Promise((ok, no) => {
    const opening = indexedDB.open(NAME, 1);
    // Certains navigateurs ne répondent parfois jamais : mieux vaut alors se passer de copie locale.
    const slow = setTimeout(() => {
      opening.onsuccess = () => opening.result.close(); // Trop tard : plus personne ne l'attend.
      no(new Error("Stockage local sans réponse."));
    }, 5000);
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
  let db = await connect(), reopening;
  const waiting = new Set(); // enregistrements dont la fin n'est pas encore connue
  const channel = globalThis.BroadcastChannel && new BroadcastChannel(NAME);

  // Tout ce que fait work est enregistré ensemble ou pas du tout. again : second et dernier essai.
  async function transaction(mode, work, again = false) {
    const used = db;
    let tx, wait;
    try {
      tx = used.transaction(["docs", "ops", "meta"], mode, { durability: "strict" });
      const result = work(tx.objectStore("docs"), tx.objectStore("ops"), tx.objectStore("meta"), again);
      await Promise.all([result, new Promise((ok, no) => {
        tx.oncomplete = ok;
        // Pas onerror : il arrive avant, quand tx.error ne dit pas encore si le stockage est plein.
        tx.onabort = () => no(tx.error ?? new Error("Enregistrement local interrompu."));
        waiting.add(wait = { used, no });
      })]);
      return result;
    } catch (e) {
      try { tx.abort(); } catch { /* déjà finie, ou jamais commencée */ }
      if (again || e.name === "QuotaExceededError") throw e;
      // Le navigateur peut couper la connexion en arrière-plan : une seule réouverture, même pour deux opérations interrompues ensemble.
      if (db === used) {
        used.close();
        // WebKit oublie parfois d'annoncer la fin des autres : passé ce délai, elles sont refaites au lieu d'être attendues sans fin.
        for (const w of waiting) if (w.used === used) setTimeout(w.no, 1000, new Error("Enregistrement local sans réponse."));
        await (reopening ??= connect().then(d => { db = d; }).finally(() => { reopening = null; }));
      }
      return transaction(mode, work, true);
    } finally { waiting.delete(wait); }
  }

  return {
    load: () => transaction("readonly", async (docs, ops, meta) => {
      const [d, o, m] = await Promise.all([request(docs.getAll()), request(ops.getAll()), request(meta.get("sync"))]);
      return { docs: new Map(d.map(x => [x.path, x.data])), ops: o, meta: m ?? {} };
    }),
    // Au second essai, le premier a pu réussir sans que l'app le sache.
    addOp: op => transaction("readwrite", async (docs, ops, meta, again) => {
      if (!again || !(await request(ops.getAll())).some(o => o.id === op.id)) ops.add(op);
    }),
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
    clear: () => transaction("readwrite", (docs, ops, meta) => { for (const s of [docs, ops, meta]) s.clear(); }),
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
