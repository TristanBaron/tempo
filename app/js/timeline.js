// Calculs du calendrier vertical. Les heures sont des chaînes "HH:MM".
import { isWeekend } from "./dates.js";

export const minutesOf = t => { const [h, m] = t.split(":"); return h * 60 + +m; };
export const clock = n => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const timed = items => items.filter(i => i.time && i.end).sort((a, b) => a.time.localeCompare(b.time));
const SHORTEST = 30; // en dessous, un bloc ne serait plus lisible

export function hourRange(items) {
  const list = timed(items);
  return [Math.min(7, ...list.map(i => Math.floor(minutesOf(i.time) / 60))), Math.max(21, ...list.map(i => Math.ceil(minutesOf(i.end) / 60)))];
}

// Répartit en colonnes les activités qui se chevauchent : {item, start, minutes, lane, of}.
export function lanes(items) {
  const out = []; let group = [], ends = [];
  const close = () => { for (const b of group) b.of = ends.length; group = []; ends = []; };
  for (const item of timed(items)) {
    const start = Math.min(minutesOf(item.time), 1440 - SHORTEST), minutes = Math.max(SHORTEST, minutesOf(item.end) - start);
    if (ends.every(e => e <= start)) close();
    let lane = ends.findIndex(e => e <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = start + minutes;
    const block = { item, start, minutes, lane, of: 1 };
    group.push(block); out.push(block);
  }
  close();
  return out;
}

export function freeSlots(items) {
  const out = []; let end = null;
  for (const i of timed(items)) {
    const start = minutesOf(i.time);
    if (end !== null && start - end >= 60) out.push({ time: clock(end), minutes: start - end });
    end = Math.max(end ?? 0, minutesOf(i.end));
  }
  return out;
}

export const MEAL_MINUTES = { matin: 30, midi: 45, collation: 30, soir: 45 };
// Heure habituelle d'un repas.
export const mealTime = (slot, date) => ({ matin: isWeekend(date) ? "09:30" : "07:30", midi: "12:30", collation: "16:30", soir: "19:30" })[slot];
const WINDOWS = { matin: [390, 630], midi: [690, 870], collation: [915, 1140], soir: [1110, 1320] };
// Heure libre la plus proche de l'heure habituelle ; sans place, l'heure habituelle.
export function mealSlot(slot, usual, busy) {
  const [from, to] = WINDOWS[slot], length = MEAL_MINUTES[slot], wish = minutesOf(usual), taken = timed(busy).map(i => [minutesOf(i.time), minutesOf(i.end)]);
  const starts = []; for (let t = from; t + length <= to; t += 15) starts.push(t);
  const free = [...starts, ...taken.map(([, end]) => end).filter(t => t >= from && t + length <= to)].filter(t => taken.every(([a, b]) => t + length <= a || t >= b));
  return clock(free.sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish) || a - b)[0] ?? wish);
}
