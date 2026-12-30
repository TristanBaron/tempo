// Compte unique : mot de passe, sessions et limitation des essais.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { HttpError } from "./http.js";

const MINUTE = 6e4, DAY = 864e5;
const SESSION = 400 * DAY; // Durée maximale d'un cookie dans les navigateurs.
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MIN_LENGTH = 12, MAX_LENGTH = 1024;
const PER_ADDRESS = { count: 5, time: 15 * MINUTE }, OVERALL = { count: 30, time: 60 * MINUTE };

const derive = promisify(scrypt);
// Un calcul à la fois : chacun occupe 64 Mo de mémoire.
let last = Promise.resolve();
const hash = (password, salt) => (last = last.catch(() => {}).then(() => derive(password.normalize("NFC"), salt, 32, COST)));

export async function setPassword(db, password) {
  if (password.length < MIN_LENGTH) throw new Error(`Le mot de passe doit avoir au moins ${MIN_LENGTH} caractères.`);
  if (password.length > MAX_LENGTH) throw new Error("Le mot de passe est trop long.");
  const salt = randomBytes(16);
  db.setPassword(`${salt.toString("hex")}:${(await hash(password, salt)).toString("hex")}`);
}

const fingerprint = token => createHash("sha256").update(token).digest("hex");

export function createAuth({ db, now = () => new Date(), secureCookie = true }) {
  const name = secureCookie ? "__Host-tempo" : "tempo";
  const cookie = (token, seconds) => `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secureCookie ? "; Secure" : ""}`;
  const fresh = token => cookie(token, SESSION / 1000);
  const tokenOf = req => (req.headers.cookie ?? "").split(";").map(c => c.trim()).find(c => c.startsWith(name + "="))?.slice(name.length + 1);
  let failures = []; // { ip, at }

  return {
    // Renvoie le cookie de la nouvelle session.
    async login(password, ip) {
      if (typeof password !== "string" || !password || password.length > MAX_LENGTH) throw new HttpError(400, "Contenu invalide.");
      const stored = db.password();
      if (!stored) throw new HttpError(503, "Aucun mot de passe n'est défini.");
      const at = now().getTime();
      failures = failures.filter(f => f.at > at - OVERALL.time);
      if (failures.length >= OVERALL.count) throw new HttpError(429, "Trop d'essais. Réessaie dans une heure.");
      if (failures.filter(f => f.ip === ip && f.at > at - PER_ADDRESS.time).length >= PER_ADDRESS.count) throw new HttpError(429, "Trop d'essais. Réessaie dans 15 minutes.");
      // Compté comme échec dès maintenant : des essais simultanés ne passent pas sous la limite.
      failures.push({ ip, at });
      const [salt, expected] = stored.split(":").map(x => Buffer.from(x, "hex"));
      if (!timingSafeEqual(await hash(password, salt), expected)) throw new HttpError(401, "Mot de passe incorrect.");
      // Le mot de passe a pu changer pendant le calcul.
      if (db.password() !== stored) throw new HttpError(401, "Mot de passe incorrect.");
      failures = failures.filter(f => f.ip !== ip);
      const token = randomBytes(32).toString("base64url");
      db.sessions.endBefore(at - SESSION);
      db.sessions.touch(fingerprint(token), at);
      return fresh(token);
    },
    // Renvoie null sans session valable, sinon le cookie à renouveler s'il y a lieu.
    check(req) {
      const token = tokenOf(req);
      if (!token) return null;
      const id = fingerprint(token), used = db.sessions.lastUsed(id), at = now().getTime();
      if (used === undefined || at - used > SESSION) return null;
      if (at - used < DAY) return { cookie: null };
      db.sessions.touch(id, at);
      return { cookie: fresh(token) };
    },
    // Renvoie le cookie qui efface celui de l'appareil.
    logout(req) {
      const token = tokenOf(req);
      if (token) db.sessions.end(fingerprint(token));
      return cookie("", 0);
    },
    logoutAll() { db.sessions.endAll(); return cookie("", 0); },
  };
}
