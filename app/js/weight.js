import { addDays, daysBetween } from "./dates.js";

// Objectif : +0,25 à 0,5 kg par semaine, jugé sur au moins 14 jours.
export function suggestKcal(weights, { kcalTarget, kcalMin, kcalChangedAt = "" }, today) {
  const oldest = addDays(today, -28);
  const recent = weights.filter(w => w.date >= oldest && w.date >= kcalChangedAt && w.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const first = recent[0], last = recent.at(-1);
  const days = first ? daysBetween(first.date, last.date) : 0;
  if (days < 14) return { change: 0, reason: "Il faut au moins deux semaines de pesées pour ajuster." };
  const rate = Math.round((last.kg - first.kg) / days * 700) / 100;
  const pace = `${rate >= 0 ? "+" : ""}${rate.toLocaleString("fr-FR")} kg par semaine`;
  if (rate < 0) return { change: 200, reason: `${pace}, tu perds du poids.` };
  if (rate < 0.25) return { change: 200, reason: `${pace}, c'est un peu lent.` };
  if (rate > 0.5 && kcalTarget - 200 >= kcalMin) return { change: -200, reason: `${pace}, c'est un peu rapide.` };
  return { change: 0, reason: rate > 0.5 ? `${pace}, un peu rapide, mais tu es déjà proche du minimum.` : `${pace}, tu es dans l'objectif.` };
}
