// Routes HTTP et contrôles d'accès.
import { createHash, timingSafeEqual } from "node:crypto";
import { createAuth } from "./auth.js";
import { clientIp, HttpError, readBody, readJson, reply } from "./http.js";
import { createMenus } from "./menus.js";
import { sendFile } from "./static.js";

const MAX_BODY = 1024 * 1024, MAX_LOGIN = 10 * 1024;
const MIN_KEY = 32, MAX_OPS = 200;
const MAX_REFUSED = 5; // Un robot ne doit pas remplir le journal.

const HEADERS = {
  // Styles en ligne : quelques tailles et couleurs sont calculées par l'app.
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const digest = text => createHash("sha256").update(text).digest();

export function createApp({ db, courses, site, publicUrl, menusKey, secureCookie, now, log = console.error } = {}) {
  const auth = db && createAuth({ db, now, secureCookie }), menus = db && createMenus({ db, now });
  const origin = publicUrl && new URL(publicUrl).origin;

  // PUBLIC_URL mal recopiée : tout est refusé, et le journal dit pourquoi, une fois par adresse.
  const refused = new Set();
  function report(received = "") {
    const address = received.slice(0, 100).replace(/[\x7f-\x9f]/g, "?"); // Ces caractères peuvent commander un terminal.
    if (!address || refused.has(address) || refused.size === MAX_REFUSED) return;
    refused.add(address);
    log(`Adresse refusée : ${JSON.stringify(address)} au lieu de ${JSON.stringify(origin)} (PUBLIC_URL).`);
  }

  // Chaque route annonce son accès : public, page (notre site), session (notre site et connecté) ou key.
  const access = {
    public() {},
    page(req) {
      if (origin && req.headers.origin === origin) return;
      report(req.headers.origin);
      throw new HttpError(403, "Demande refusée.");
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
    // Essai de liaison avec la tâche Claude, à retirer après le premier envoi réussi.
    "/api/essai": { POST: ["key", async req => ({ recu: (await readBody(req, MAX_BODY)).length })] },
    ...(auth && {
      "/api/login": { POST: ["page", async (req, res) => {
        const body = await readJson(req, MAX_LOGIN);
        res.setHeader("Set-Cookie", await auth.login(body?.password, clientIp(req)));
      }] },
      "/api/logout": { POST: ["page", (req, res) => { res.setHeader("Set-Cookie", auth.logout(req)); }] },
      "/api/logout-all": { POST: ["session", (req, res) => { res.setHeader("Set-Cookie", auth.logoutAll()); }] },
      "/api/courses": { POST: ["session", async () => { await courses?.refresh(); }] },
      "/api/menus": {
        GET: ["key", req => menus.read(new URLSearchParams(req.url.split("?")[1]).get("semaine"))],
        POST: ["key", async (req, res) => {
          const body = await readJson(req, MAX_BODY);
          if (menus.receive(body)) res.statusCode = 201;
          return { monday: body.monday, count: body.meals.length };
        }],
      },
      "/api/sync": { POST: ["session", async req => {
        const body = await readJson(req, MAX_BODY);
        if (!Array.isArray(body?.ops) || body.ops.length > MAX_OPS) throw new HttpError(400, "Contenu invalide.");
        return db.sync(body);
      }] },
    }),
  };

  async function app(req, res) {
    const path = req.url.split("?")[0];
    for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
    try {
      const file = site?.files.get(path);
      if (file) {
        if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Méthode refusée.");
        return sendFile(req, res, file);
      }
      const route = Object.hasOwn(routes, path) ? routes[path] : null;
      if (!route) throw new HttpError(404, "Adresse inconnue.");
      if (!Object.hasOwn(route, req.method)) throw new HttpError(405, "Méthode refusée.");
      const [kind, run] = route[req.method];
      access[kind](req, res);
      const data = await run(req, res);
      await reply(res, data === undefined ? 204 : res.statusCode, data);
    } catch (e) {
      if (req.destroyed && !req.complete && !(e instanceof HttpError)) return; // Le client est parti.
      const known = e instanceof HttpError;
      // Le journal garde l'adresse et le type d'erreur, jamais le contenu reçu.
      if (!known) log(`${req.method} ${path} : ${e.name}`);
      await reply(res, known ? e.status : 500, known ? e.data : { error: "Erreur interne." });
    }
  }
  app.access = Object.entries(routes).flatMap(([path, methods]) => Object.entries(methods).map(([method, [kind]]) => `${method} ${path} ${kind}`));
  return app;
}
