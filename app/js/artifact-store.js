// Stockage de la première version, remplacé par store.js quand l'app sera reliée au serveur.
export function openStore(db) {
  const queues = new Map();
  const enqueue = (path, write) => {
    const next = (queues.get(path) ?? Promise.resolve()).catch(() => {}).then(write);
    queues.set(path, next);
    return next;
  };
  return {
    watch(collection, onData, { where = [], onError } = {}) {
      const query = where.reduce((q, w) => q.where(...w), db.collection(collection));
      return query.onSnapshot(s => onData(s.docs.map(d => ({ ...d.data(), id: d.id })), s.metadata.fromCache), onError);
    },
    async create(collection, data) {
      const ref = db.collection(collection).doc();
      await ref.set(data);
      return ref.id;
    },
    put: (path, data) => enqueue(path, () => db.doc(path).set(data)),
    patch: (path, fields) => enqueue(path, () => db.doc(path).update(fields)),
    // Comme patch, mais crée le document s'il n'existe pas encore.
    merge: (path, fields) => enqueue(path, async () => {
      const ref = db.doc(path);
      return (await ref.get()).exists ? ref.update(fields) : ref.set(fields);
    }),
    remove: path => enqueue(path, () => db.doc(path).delete()),
  };
}
