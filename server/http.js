// Lecture des demandes et réponses JSON.
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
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

export function reply(res, status, data) {
  res.setHeader("Cache-Control", "no-store");
  if (data === undefined) return res.writeHead(status).end();
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data));
}

// Adresse du client : la dernière valeur est celle ajoutée par notre proxy, les autres peuvent être inventées.
export const clientIp = req => req.headers["x-forwarded-for"]?.split(",").pop().trim() || req.socket.remoteAddress;
