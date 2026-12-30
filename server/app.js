// Routes HTTP et contrôles d'accès.
import { createHash, timingSafeEqual } from "node:crypto";
import { createAuth } from "./auth.js";
import { clientIp, HttpError, readBody, readJson, reply } from "./http.js";

const MAX_BODY = 1024 * 1024, MAX_LOGIN = 10 * 1024;
const MIN_KEY = 32;

const digest = text => createHash("sha256").update(text).digest();

export function createApp({ db, publicUrl, menusKey, secureCookie, now, log = console.error } = {}) {
  const auth = db && createAuth({ db, now, secureCookie });
  const site = publicUrl && new URL(publicUrl).origin;

  // Chaque route annonce son accès : public, page (notre site), session (notre site et connecté) ou key.
  const access = {
    public() {},
    page(req) {
      if (!site || req.headers.origin !== site) throw new HttpError(403, "Demande refusée.");
    },
    session(req, res) {
      access.page(req);
      const session = auth.check(req);
      if (!session) throw new HttpError(401, "Connexion nécessaire.");
      if (session.cookie) res.setHeader("Set-Cookie", session.cookie);
    },
    key(req) {
      if (!menusKey || menusKey.length < MIN_KEY) throw new HttpError(503, "Clé des menus non configurée.");
      if (!timingSafeEqual(digest(req.headers["x-tempo-key"] ?? ""), digest(menusKey))) throw new HttpError(401, "Clé refusée.");
    },
  };
  const routes = {
    "/api/health": { GET: ["public", () => ({ ok: true })] },
    // Essai de liaison avec la tâche Claude, retiré quand les menus arrivent.
    "/api/essai": { POST: ["key", async req => ({ recu: (await readBody(req, MAX_BODY)).length })] },
    ...(auth && {
      "/api/login": { POST: ["page", async (req, res) => {
        const body = await readJson(req, MAX_LOGIN);
        res.setHeader("Set-Cookie", await auth.login(body?.password, clientIp(req)));
      }] },
      "/api/logout": { POST: ["page", (req, res) => { res.setHeader("Set-Cookie", auth.logout(req)); }] },
      "/api/logout-all": { POST: ["session", (req, res) => { res.setHeader("Set-Cookie", auth.logoutAll()); }] },
    }),
  };

  return async (req, res) => {
    const path = req.url.split("?")[0];
    try {
      const route = Object.hasOwn(routes, path) ? routes[path] : null;
      if (!route) throw new HttpError(404, "Adresse inconnue.");
      if (!Object.hasOwn(route, req.method)) throw new HttpError(405, "Méthode refusée.");
      const [kind, run] = route[req.method];
      access[kind](req, res);
      const data = await run(req, res);
      reply(res, data === undefined ? 204 : 200, data);
    } catch (e) {
      if (req.destroyed && !req.complete && !(e instanceof HttpError)) return; // Le client est parti.
      const known = e instanceof HttpError;
      // Le journal garde l'adresse et le type d'erreur, jamais le contenu reçu.
      if (!known) log(`${req.method} ${path} : ${e.name}`);
      reply(res, known ? e.status : 500, { error: known ? e.message : "Erreur interne." });
    }
  };
}
