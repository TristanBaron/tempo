// Ce qui se passe maintenant ou juste après. Les heures sont des chaînes "HH:MM".
const minutes = t => { const [h, m] = t.split(":"); return h * 60 + +m; };
export const addMinutes = (time, n) => { const t = Math.min(minutes(time) + n, 1439); return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

export function progress({ time, end }, now) {
  if (!time || !end) return 0;
  return Math.min(1, Math.max(0, (minutes(now) - minutes(time)) / (minutes(end) - minutes(time) || 1)));
}
export const EVENING = "18:00";
// Une journée entière n'est montrée que s'il ne reste rien à heure fixe, et pas le soir.
export function spotlight(items, now) {
  const running = items.filter(i => i.time && i.time <= now && now < i.end).sort((a, b) => (a.kind === "repas") - (b.kind === "repas") || b.time.localeCompare(a.time));
  return running[0] ?? items.filter(i => i.time > now).sort((a, b) => a.time.localeCompare(b.time))[0] ?? (now < EVENING && items.find(i => !i.time) || null);
}
export function timing(item, now) {
  if (!item.time) return "Toute la journée";
  if (item.time <= now) return `En cours jusqu'à ${item.end}`;
  const wait = minutes(item.time) - minutes(now);
  return wait <= 90 ? `Dans ${wait} min` : `À ${item.time}`;
}
