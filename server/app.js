// Routes HTTP et contrôles d'accès.
import { createHash, timingSafeEqual } from "node:crypto";

const MAX_BODY = 1024 * 1024;
const MIN_KEY = 32;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const digest = text => createHash("sha256").update(text).digest();
function checkKey(req, key) {
  if (!key || key.length < MIN_KEY) throw new HttpError(503, "Clé des menus non configurée.");
  if (!timingSafeEqual(digest(req.headers["x-tempo-key"] ?? ""), digest(key))) throw new HttpError(401, "Clé refusée.");
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  // Au-delà de la limite, le reste est lu sans être gardé : le client reçoit ainsi la réponse.
  for await (const chunk of req) if ((size += chunk.length) <= MAX_BODY) chunks.push(chunk);
  if (size > MAX_BODY) throw new HttpError(413, "Envoi trop volumineux.");
  return Buffer.concat(chunks);
}

function reply(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

export function createApp({ menusKey, log = console.error } = {}) {
  const routes = {
    "/api/health": { GET: () => ({ ok: true }) },
    // Essai de liaison avec la tâche Claude, retiré quand les menus arrivent.
    "/api/essai": { POST: async req => { checkKey(req, menusKey); return { recu: (await readBody(req)).length }; } },
  };
  return async (req, res) => {
    const path = req.url.split("?")[0];
    try {
      const route = Object.hasOwn(routes, path) ? routes[path] : null;
      if (!route) throw new HttpError(404, "Adresse inconnue.");
      if (!Object.hasOwn(route, req.method)) throw new HttpError(405, "Méthode refusée.");
      reply(res, 200, await route[req.method](req));
    } catch (e) {
      if (req.destroyed && !req.complete) return; // Le client est parti.
      // Le journal garde l'adresse et le type d'erreur, jamais le contenu reçu.
      if (!(e instanceof HttpError)) log(`${req.method} ${path} : ${e.name}`);
      reply(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : "Erreur interne." });
    }
  };
}
