// Fichiers de l'app, lus une fois au démarrage : une page ne mélange jamais deux versions.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
};
const digest = data => createHash("sha256").update(data).digest("hex").slice(0, 32);

function* walk(dir, url = "/") {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) yield* walk(join(dir, entry.name), `${url}${entry.name}/`);
    else yield [url + entry.name, join(dir, entry.name)];
  }
}

const entry = (body, type) => ({ body, type, etag: `"${digest(body)}"` });

// files : adresse exacte -> fichier. Seules ces adresses existent, un chemin inventé ne mène nulle part.
export function loadFiles(dir) {
  const files = new Map();
  for (const [url, path] of walk(dir)) {
    const type = TYPES[extname(path)];
    if (!type) throw new Error(`Type de fichier non prévu : ${url}`);
    files.set(url, entry(readFileSync(path), type));
  }
  const version = digest([...files].map(([url, f]) => url + f.etag).join("\n"));
  if (files.has("/index.html")) files.set("/", files.get("/index.html"));
  // sw.js reçoit la version et la liste de ce qu'il doit garder pour ouvrir l'app sans réseau.
  const sw = files.get("/sw.js");
  if (sw) {
    const kept = [...files.keys()].filter(url => url !== "/sw.js" && url !== "/index.html" && !url.endsWith(".txt"));
    files.set("/sw.js", entry(Buffer.from(sw.body.toString().replace("__VERSION__", version).replace("__FILES__", JSON.stringify(kept))), sw.type));
  }
  for (const file of files.values()) file.version = version;
  return { files, version };
}

export function sendFile(req, res, { body, type, etag, version }) {
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("ETag", etag);
  res.setHeader("X-Tempo-Version", version);
  if (req.headers["if-none-match"] === etag) return res.writeHead(304).end();
  res.writeHead(200, { "Content-Type": type, "Content-Length": body.length }).end(req.method === "HEAD" ? undefined : body);
}
