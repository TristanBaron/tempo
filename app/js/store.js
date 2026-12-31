// Seul accès aux données : l'écran lit la copie de l'appareil, avec les modifications en attente appliquées dessus.
import { applyOp, isObject } from "./ops.js";

const MAX_OPS = 200, MAX_BYTES = 900 * 1024; // Sous les limites du serveur : 200 lots et 1 Mo.
const FILTERS = { "==": (a, b) => a === b, ">=": (a, b) => a >= b };

const FAILURES = { 401: "login", 403: "refused" }; // Tout autre échec compte comme « hors ligne ».
const failure = code => Object.assign(new Error(code), { code });
const stateOf = e => (Object.values(FAILURES).includes(e.code) ? e.code : "offline");
const sizeOf = value => new TextEncoder().encode(JSON.stringify(value)).length;

// Envoi au serveur. Les délais évitent qu'une connexion figée bloque la file ; le second laisse un réseau lent tout recevoir.
export const httpSend = ({ fetch = globalThis.fetch, url = "/api/sync", timeout = 20e3, reading = 120e3 } = {}) => async body => {
  const stop = new AbortController(), end = () => stop.abort();
  let timer = setTimeout(end, timeout);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: stop.signal });
    if (!r.ok) throw failure(FAILURES[r.status]);
    clearTimeout(timer); timer = setTimeout(end, reading);
    return await r.json();
  } catch (e) { throw failure(stateOf(e)); }
  finally { clearTimeout(timer); end(); } // Une réponse laissée sans lecture ne garde pas la connexion ouverte.
};

// Une page d'erreur ou un portail Wi-Fi ne doit jamais passer pour une réponse du serveur.
function check(r, ops) {
  const valid = isObject(r) && typeof r.epoch === "string" && Number.isInteger(r.rev) && Array.isArray(r.docs) && Array.isArray(r.results)
    && r.docs.every(d => typeof d?.path === "string" && (d.data === null || isObject(d.data)))
    && r.results.length === ops.length && r.results.every((x, i) => x?.id === ops[i].id && typeof x.ok === "boolean");
  if (!valid) throw failure("offline");
}

function nextBatch(ops) {
  let bytes = 0, count = 0;
  while (count < Math.min(ops.length, MAX_OPS) && ((bytes += sizeOf(ops[count])) <= MAX_BYTES || !count)) count++;
  return ops.slice(0, count);
}

export async function openStore(local, { send, onStatus = () => {}, onRefused = () => {}, now = () => new Date() }) {
  let { docs, ops, meta } = await local.load();
  let state = "offline", view;
  const unsaved = new Set(), watchers = new Set();

  // La copie locale est lue et écrite une opération à la fois : une relecture n'oublie jamais une modification.
  let last = Promise.resolve();
  const inTurn = work => (last = last.catch(() => {}).then(work));

  // « saving » tant qu'une modification affichée n'est pas encore écrite sur l'appareil.
  const status = () => ({ state: unsaved.size ? "saving" : state, pending: ops.length, lastSync: meta.lastSync ? new Date(meta.lastSync) : null });
  const apply = op => { for (const [path, doc] of applyOp(p => view.get(p), op)) if (doc) view.set(path, doc); else view.delete(path); };
  let announced = JSON.stringify(status());
  // Une erreur de l'écran ne doit empêcher ni l'enregistrement ni l'envoi.
  const safely = (f, ...args) => { try { f(...args); } catch (e) { console.error(e); } };
  function notify() {
    for (const w of watchers) safely(w);
    const key = JSON.stringify(status());
    if (key !== announced) { announced = key; safely(onStatus, status()); }
  }
  const rebuild = () => { view = new Map(docs); ops.forEach(apply); };
  const refresh = () => { rebuild(); notify(); };
  // Un autre onglet a pu recevoir, envoyer ou ajouter des modifications.
  const reload = () => inTurn(async () => {
    const saved = await local.load();
    ({ docs, meta } = saved);
    ops = [...saved.ops, ...unsaved];
    refresh();
    return saved.ops;
  });

  async function write(items) {
    // Même forme que sur le serveur, et indépendante des objets de l'écran.
    const op = JSON.parse(JSON.stringify({ id: crypto.randomUUID(), items }));
    if (sizeOf(op) > MAX_BYTES) throw new Error("Modification trop volumineuse.");
    unsaved.add(op); ops.push(op); apply(op); notify();
    try { await inTurn(() => local.addOp(op).finally(() => unsaved.delete(op))); }
    catch (e) { ops = ops.filter(o => o !== op); refresh(); throw e; }
    notify();
    local.tell("changed");
  }

  // Un envoi et sa réponse. Renvoie true s'il reste des modifications.
  const exchange = () => local.exclusive(async () => {
    const batch = nextBatch(await reload());
    const r = await send({ epoch: meta.epoch ?? null, since: meta.since ?? 0, ops: batch });
    check(r, batch);
    const refused = r.results.filter(x => !x.ok), done = new Set(batch.map(o => o.id));
    const next = { epoch: r.epoch, since: r.rev, lastSync: now().getTime() };
    await inTurn(async () => {
      await local.commit({ docs: r.docs, doneIds: [...done], meta: next, reset: !!r.reset });
      docs = new Map(r.reset ? [] : docs);
      for (const { path, data } of r.docs) if (data) docs.set(path, data); else docs.delete(path);
      ops = ops.filter(o => !done.has(o.id));
      meta = next; state = "ok";
      refresh();
    });
    local.tell("synced");
    for (const x of refused) safely(onRefused, x.error, batch.find(o => o.id === x.id));
    return ops.length > 0;
  });
  async function run() {
    try { while (await exchange()); }
    catch (e) { state = stateOf(e); notify(); }
    return { ...status(), state };
  }
  // Une demande faite pendant un envoi en lance un autre ensuite : le premier a pu partir trop tôt.
  let running = null, following = null;
  function sync() {
    if (running) return (following ??= running.then(() => { following = null; return sync(); }));
    return (running = run().finally(() => { running = null; }));
  }

  local.onTold(message => {
    if (message === "synced") state = "ok";
    if (message === "cleared") state = "login";
    reload().catch(() => {}); // Relu de toute façon au prochain envoi.
  });
  rebuild();

  return {
    // cached reste vrai tant qu'aucune synchronisation n'a réussi : une liste vide ne veut alors rien dire.
    watch(collection, onData, { where = [] } = {}) {
      const prefix = collection + "/";
      let previous;
      const update = () => {
        const list = [];
        for (const [path, doc] of view) if (path.startsWith(prefix) && where.every(([field, op, value]) => FILTERS[op](doc[field], value))) list.push({ ...doc, id: path.slice(prefix.length) });
        list.sort((a, b) => (a.id < b.id ? -1 : 1));
        const text = JSON.stringify([list, !meta.lastSync]);
        if (text === previous) return;
        previous = text;
        onData(...JSON.parse(text));
      };
      watchers.add(update);
      update();
      return () => watchers.delete(update);
    },
    async create(collection, data) {
      const id = crypto.randomUUID();
      await write([{ type: "put", path: `${collection}/${id}`, data }]);
      return id;
    },
    put: (path, data) => write([{ type: "put", path, data }]),
    patch: (path, data) => write([{ type: "patch", path, data }]),
    // Comme patch, mais crée le document s'il n'existe pas encore.
    merge: (path, data) => write([{ type: "merge", path, data }]),
    remove: path => write([{ type: "remove", path }]),
    // Plusieurs modifications acceptées ou refusées ensemble.
    batch: write,
    sync, status,
    // Déconnexion : attend la fin d'un envoi, sinon sa réponse remplirait la copie à nouveau.
    async clear() {
      await local.exclusive(() => inTurn(() => local.clear()));
      state = "login";
      await reload();
      local.tell("cleared");
    },
  };
}
