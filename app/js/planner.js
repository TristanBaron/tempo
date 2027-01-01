// Place le travail d'une tâche dans les moments libres, en créneaux d'une heure au plus.
// Un créneau : { minutes, done, date, time, pinned }. date vaut null sans place ; pinned : posé à la main.
import { addDays, daysBetween, mondayOf } from "./dates.js";
import { addMinutes } from "./next.js";
import { sessionsOn } from "./sport.js";
import { clock, MEAL_MINUTES, mealSlot, mealTime, minutesOf } from "./timeline.js";

const LONGEST = 60, PAUSE = 15, STEP = 15, FROM = 9 * 60, TO = 21 * 60;
const AHEAD = 27, NO_DUE = 6, LATE = 2; // Jours où chercher : au plus, sans date limite, une fois en retard.
const HEAVY = 180; // Minutes de travail personnel au-delà desquelles un jour est évité.
const OFF = /vacances|f[ée]ri[ée]|cong[ée]s/i; // L'emploi du temps les écrit comme des cours.

export const split = minutes => {
  const n = Math.ceil(minutes / LONGEST), size = Math.floor(minutes / n);
  return Array.from({ length: n }, (_, i) => (i ? size : minutes - size * (n - 1)));
};
export const newParts = (minutes, from = 1) => Object.fromEntries(split(minutes).map((m, i) => [from + i, { minutes: m, done: false, date: null, time: null }]));

// Un créneau retiré reste écrit à null : une modification ne peut pas effacer un champ.
const entries = task => (task.minutes ? Object.entries(task.parts ?? {}).filter(([, p]) => p).map(([key, p]) => ({ key, ...p })) : []);
export const partsOf = task => entries(task).sort((a, b) => !a.date - !b.date || `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`) || a.key - b.key);
export const partsOn = (tasks, date) => tasks.flatMap(task => {
  const all = partsOf(task);
  return all.map((part, i) => ({ task, part, rank: i + 1, total: all.length })).filter(({ part }) => part.date === date && (part.done || !task.done));
});

// Modification des créneaux pour une nouvelle durée : ce qui est fait reste compté.
export function resize(task, minutes) {
  if (minutes === (task.minutes ?? null)) return {};
  const all = Object.entries(task.parts ?? {}).filter(([, p]) => p), done = all.filter(([, p]) => p.done).reduce((n, [, p]) => n + p.minutes, 0);
  const removed = Object.fromEntries(all.filter(([, p]) => !p.done).map(([key]) => [key, null])), left = (minutes ?? 0) - done;
  return { ...removed, ...(left > 0 && newParts(left, Math.max(0, ...Object.keys(task.parts ?? {}).map(Number)) + 1)) };
}

export const courseNames = docs => [...new Set(docs.flatMap(d => d.courses ?? []).map(c => c.subject))].filter(s => s && !OFF.test(s)).sort((a, b) => a.localeCompare(b, "fr"));

const coursesOn = (docs, date) => (docs.find(d => d.id === mondayOf(date))?.courses ?? []).filter(c => c.date === date && c.start && c.end && !OFF.test(c.subject));
// Moments pris : [début, fin, pause à laisser]. L'heure des repas est réservée même sans menu.
function taken({ courseDocs, sessions }, date) {
  const busy = [...coursesOn(courseDocs, date).map(c => ({ time: c.start, end: c.end })), ...sessionsOn(sessions, date).map(s => ({ time: s.time, end: addMinutes(s.time, s.minutes) }))];
  const meals = Object.keys(MEAL_MINUTES).map(slot => { const start = minutesOf(mealSlot(slot, mealTime(slot, date), busy)); return [start, start + MEAL_MINUTES[slot], 0]; });
  return [...busy.map(b => [minutesOf(b.time), minutesOf(b.end), PAUSE]), ...meals];
}

// Créneaux à déplacer pour que tout tienne : { tâche: { créneau: { date, time, pinned } } }. Ce qui convient encore ne bouge pas.
export function arrange(tasks, ctx) {
  const { today, time, courseDocs } = ctx, days = new Map(), moves = {};
  const open = tasks.filter(t => !t.done && t.minutes).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const day = date => { if (!days.has(date)) days.set(date, { taken: taken(ctx, date), load: 0, tasks: [] }); return days.get(date); };
  const use = (task, date, start, minutes) => { const d = day(date); d.taken.push([start, start + minutes, PAUSE]); d.load += minutes; d.tasks.push(task.id); };
  // Le jour même de la date limite, il faut avoir fini avant le cours concerné.
  const closing = (task, date) => Math.min(TO, ...(task.due === date && task.course ? coursesOn(courseDocs, date).filter(c => c.subject === task.course).map(c => minutesOf(c.start)) : []));
  const free = (date, start, end, pause) => day(date).taken.every(([a, b, p]) => end + Math.min(p, pause) <= a || start >= b + Math.min(p, pause));
  const fits = (task, p) => {
    if (!p.date || p.date < today) return false;
    if (p.pinned) return true;
    const start = minutesOf(p.time), end = start + p.minutes;
    return !(task.due >= today && p.date > task.due) && end <= closing(task, p.date) && free(p.date, start, end, 0);
  };
  const waiting = [];
  for (const task of open) for (const p of entries(task)) {
    if (p.done) continue;
    if (fits(task, p)) use(task, p.date, minutesOf(p.time), p.minutes); else waiting.push([task, p]);
  }
  const place = (task, minutes, first, last, target) => {
    let best;
    for (let date = first; date <= last; date = addDays(date, 1)) {
      const end = closing(task, date), from = date === today ? Math.max(FROM, Math.ceil((minutesOf(time) + 5) / STEP) * STEP) : FROM;
      for (let start = from; start + minutes <= end; start += STEP) {
        if (!free(date, start, start + minutes, PAUSE)) continue;
        const { load, tasks: there } = day(date);
        const cost = 3 * there.filter(id => id === task.id).length + load / 60 + (load + minutes > HEAVY ? 5 : 0) + Math.abs(daysBetween(first, date) - target) / 2;
        if (!best || cost < best.cost) best = { cost, date, start };
        break;
      }
    }
    return best;
  };
  for (const task of open) {
    const list = waiting.filter(([t]) => t === task).map(([, p]) => p);
    const limit = addDays(today, AHEAD), wish = !task.due ? addDays(today, NO_DUE) : task.due < today ? addDays(today, LATE) : task.due === today ? today : addDays(task.due, -1), last = wish < limit ? wish : limit;
    const length = daysBetween(today, last) + 1;
    list.forEach((p, i) => {
      const spot = place(task, p.minutes, today, last, Math.floor(i * length / list.length)) ?? (task.due > last && task.due <= limit ? place(task, p.minutes, task.due, task.due, 0) : undefined);
      if (spot) use(task, spot.date, spot.start, p.minutes); else if (!p.date) return;
      (moves[task.id] ??= {})[p.key] = { date: spot?.date ?? null, time: spot ? clock(spot.start) : null, pinned: false };
    });
  }
  return moves;
}
