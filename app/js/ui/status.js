// Textes de la ligne d'état et des heures de lecture.
import { addDays, formatDay, parisParts } from "../dates.js";

const plural = n => `${n} modification${n > 1 ? "s" : ""} en attente`;
export { plural as waitingText };
const PROBLEMS = { login: "Reconnecte-toi", refused: "Adresse refusée par le serveur", offline: "Hors ligne" };

// tried : une première synchronisation a déjà répondu ou échoué.
export function statusText({ state, pending, lastSync }, tried) {
  if (!tried) return "Synchronisation…";
  if (state === "saving") return "Enregistrement…";
  if (state === "ok") return pending ? "Envoi…" : `À jour, ${parisParts(lastSync).time}`;
  return PROBLEMS[state] + (pending ? `, ${plural(pending)}` : "");
}

// Premier écran : pourquoi rien n'est encore arrivé. Le dernier argument est l'adresse de la page, comme location.
export function problemText(state, { origin, protocol, hostname }) {
  if (state !== "refused") return "Impossible de joindre le serveur. Vérifie ton réseau, l'app continue d'essayer.";
  if (protocol === "http:" && hostname !== "localhost") return "Ouvre l'app avec son adresse en https.";
  return `Le serveur refuse cette adresse. PUBLIC_URL doit être exactement ${origin} dans sa configuration.`; // pas de point collé à l'adresse : il serait recopié avec
}

// « à 08:00 », avec le jour si ce n'est pas aujourd'hui.
export function whenRead(at, today) {
  const { date, time } = parisParts(at);
  return `${date === today ? "" : date === addDays(today, -1) ? "hier " : formatDay(date) + " "}à ${time}`;
}
