// Faux window.claude : stockage conservé entre rechargements, agenda et réponses pilotés par le test.
(() => {
  const KEY = "__db", load = () => JSON.parse(localStorage.getItem(KEY) || "{}");
  const subs = new Set(), frozen = x => Object.freeze(structuredClone(x));
  const save = d => { localStorage.setItem(KEY, JSON.stringify(d)); subs.forEach(f => f()); };
  const snap = (path, v) => ({ id: path.split("/").pop(), exists: v !== undefined, data: () => v && frozen(v), metadata: { fromCache: false } });
  const merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) ? merge({ ...(a[k] || {}) }, b[k]) : b[k]; return a; };
  const doc = path => ({ id: path.split("/").pop(), path,
    get: async () => snap(path, load()[path]),
    set: async v => { if (T.failWrites || (T.failAfter !== undefined && T.failAfter-- === 0)) throw { code: "unavailable" }; const d = load(); d[path] = structuredClone(v); save(d); },
    update: async v => { if (T.failWrites) throw { code: "unavailable" }; const d = load(); if (!d[path]) throw { code: "invalid_argument" }; d[path] = merge(d[path], structuredClone(v)); save(d); },
    delete: async () => { const d = load(); delete d[path]; save(d); } });
  const query = (name, filters = []) => ({
    where: (f, op, v) => query(name, [...filters, [f, op, v]]), limit: () => query(name, filters), orderBy: () => query(name, filters),
    doc: id => doc(name + "/" + (id ?? "id" + Math.random().toString(36).slice(2))),
    onSnapshot(cb) {
      const run = () => { const d = load(); const docs = Object.keys(d).filter(p => p.startsWith(name + "/")).sort()
        .filter(p => filters.every(([f, op, v]) => (op === "==" ? d[p][f] === v : op === ">=" ? d[p][f] >= v : false))).map(p => snap(p, d[p]));
        cb({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }); };
      subs.add(run); setTimeout(run); return () => subs.delete(run);
    } });
  const T = (window.__test = { calls: [], samples: [], answers: [], pages: null, mcpError: null, set: (p, v) => { const d = load(); d[p] = v; save(d); }, all: load });
  const caps = { db: { doc, collection: n => query(n) },
    mcp: { callTool: async (server, tool, input) => {
      T.calls.push({ server, tool, input }); if (T.mcpError) throw { code: T.mcpError };
      if (tool === "list_calendars") return { payload: { calendars: [{ id: "perso", summary: "moi" }, { id: "c1", summary: "Cours" }] } };
      const pages = JSON.parse(localStorage.getItem("__pages") || "[[]]"), i = +(input.pageToken || 0);
      return { payload: { events: pages[i], ...(pages[i + 1] && { nextPageToken: String(i + 1) }) } }; } },
    sample: Object.assign(async () => {}, { json: async prompt => { T.samples.push(prompt); await new Promise(r => setTimeout(r, T.delay ?? 80)); const a = T.answers.shift(); if (a?.code) throw a; return a; } }) };
  window.claude = { use: async n => (localStorage.getItem("__no") === n ? null : caps[n] ?? null) };
})();
