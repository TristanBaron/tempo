// Textes de la ligne d'état et des heures de lecture.
import { addDays, formatDay, parisParts } from "../dates.js";

const plural = n => `${n} modification${n > 1 ? "s" : ""} en attente`;
export { plural as waitingText };

// tried : une première synchronisation a déjà répondu ou échoué.
export function statusText({ state, pending, lastSync }, tried) {
  if (!tried) return "Synchronisation…";
  if (state === "saving") return "Enregistrement…";
  if (state === "ok") return pending ? "Envoi…" : `À jour, ${parisParts(lastSync).time}`;
  return (state === "login" ? "Reconnecte-toi" : "Hors ligne") + (pending ? `, ${plural(pending)}` : "");
}

// « à 08:00 », avec le jour si ce n'est pas aujourd'hui.
export function whenRead(at, today) {
  const { date, time } = parisParts(at);
  return `${date === today ? "" : date === addDays(today, -1) ? "hier " : formatDay(date) + " "}à ${time}`;
}
