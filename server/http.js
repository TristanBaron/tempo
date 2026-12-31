// Lecture des demandes et réponses JSON.
import { promisify } from "node:util";
import zlib from "node:zlib";

const MIN_GZIP = 1024; // En dessous, compresser ne fait rien gagner.
const GZIP = /(^|,)\s*gzip\s*(?!;\s*q=0(\.0*)?\s*(,|$))(;|,|$)/i; // « gzip;q=0 » est un refus.

export class HttpError extends Error {
  constructor(status, message, data = { error: message }) { super(message); this.status = status; this.data = data; }
}

// Au-delà de la limite, un peu de la suite est lue sans être gardée : le client reçoit ainsi la réponse.
export async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
    else if (size > limit * 4) break;
  }
  if (size > limit) throw new HttpError(413, "Envoi trop volumineux.");
  return Buffer.concat(chunks);
}

export async function readJson(req, limit) {
  const body = await readBody(req, limit);
  try { return JSON.parse(body); } catch { throw new HttpError(400, "Contenu invalide."); }
}

// Une grande réponse part compressée si le client l'accepte. En cas d'échec, elle part telle quelle.
export async function reply(res, status, data) {
  res.setHeader("Cache-Control", "no-store");
  if (data === undefined) return res.writeHead(status).end();
  const text = JSON.stringify(data), big = text.length > MIN_GZIP;
  const packed = big && GZIP.test(res.req.headers["accept-encoding"]) && await promisify(zlib.gzip)(text).catch(() => null);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...(big && { Vary: "Accept-Encoding" }), ...(packed && { "Content-Encoding": "gzip", "Content-Length": packed.length }) }).end(packed || text);
}

// Adresse du client : la dernière valeur est celle ajoutée par notre proxy, les autres peuvent être inventées.
export const clientIp = req => req.headers["x-forwarded-for"]?.split(",").pop().trim() || req.socket.remoteAddress;
