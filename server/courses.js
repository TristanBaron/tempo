// Lit l'emploi du temps et range les cours par semaine. Une lecture ratée ne supprime jamais rien.
import { parseCourse } from "../app/js/courses.js";
import { addDays, mondayOf, parisParts, todayParis } from "../app/js/dates.js";
import { parseIcs } from "./ics.js";

const HORIZON = 500, PAST = 28; // jours suivis, et jours consultables avant la semaine en cours
const firstDay = today => addDays(mondayOf(today), -PAST); // lundi de la plus ancienne semaine visible dans l'app
const PAUSE = 60e3;

// Message prévu pour l'écran : jamais le lien, qui donne accès à l'emploi du temps.
class ReadError extends Error {}

export async function fetchCalendar(url, { timeout = 20e3, limit = 5 * 1024 * 1024 } = {}) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (r.status !== 200) { await r.body?.cancel(); throw new ReadError(`Lecture du calendrier impossible : code ${r.status}.`); }
    const chunks = [];
    let size = 0;
    for await (const chunk of r.body) {
      if ((size += chunk.length) > limit) throw new ReadError("Calendrier trop volumineux.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw new ReadError(e.name === "TimeoutError" ? "Le calendrier n'a pas répondu à temps." : "Calendrier injoignable.");
  }
}

function checkLink(link) {
  if (!link) throw new ReadError("Lien des cours non configuré.");
  const url = URL.parse(link.trim().replace(/^webcals?:/i, "https:"));
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new ReadError("Lien des cours invalide.");
  return url.href;
}

function parse(text) {
  try { return parseIcs(text); } catch (e) { throw new ReadError(e.message); }
}
// Un cours par jour : un événement de plusieurs jours apparaît sur chacun, dans la limite des jours suivis.
function toCourses(e, today) {
  const from = parisParts(new Date(e.start)), to = parisParts(new Date(Math.max(e.start, e.end)));
  const end = e.end > e.start ? todayParis(new Date(e.end - 1)) : from.date, first = firstDay(today), last = addDays(today, HORIZON), out = [];
  for (let date = from.date < first ? first : from.date; date <= end && date < last; date = addDays(date, 1)) {
    const start = date === from.date ? from.time : "00:00", stop = date === to.date ? to.time : "";
    const at = time => (e.allDay || (start === "00:00" && !stop) ? { date } : { dateTime: `${date}T${time}` }); // jour couvert en entier
    out.push(parseCourse({ id: date === from.date ? e.uid : `${e.uid}@${date}`, summary: e.title, location: e.location, description: e.description, start: at(start), end: at(stop || "23:59") }));
  }
  return out;
}
const order = c => c.date + c.start + c.id;
// Reconnaît un cours sans son identifiant : certains calendriers en changent à chaque lecture.
const key = c => c.date + c.start + c.type + c.subject;
// Identifiant sans le numéro ajouté aux séances qui le partagent : il se décale dès que l'une d'elles sort du calendrier.
const uid = c => c.id.replace(/#\d+$/, "");

// Ce qui est à venir suit le calendrier. Les cours passés restent, ceux d'aujourd'hui compris ; il complète seulement les jours vides.
function merge(known, received, today, time) {
  const over = known.filter(c => c.date === today && c.end && c.end <= time);
  const filled = new Set(known.map(c => c.date)), first = firstDay(today), last = addDays(today, HORIZON);
  const next = received.filter(c => c.date >= first && c.date < last && (c.date >= today || !filled.has(c.date)));
  if (!next.some(c => c.date >= today) && known.some(c => c.date >= today && !over.includes(c))) throw new ReadError("Calendrier reçu vide : derniers cours conservés.");
  // Un cours nouveau dont l'identifiant est connu a été déplacé : il remplace la dernière séance de cet identifiant sortie du calendrier, donc à venir plutôt que finie.
  // Une séance finie dont une plus tardive a repris le numéro était sortie dès la lecture précédente : elle reste.
  const before = new Set(known.map(key)), after = new Set(next.map(key)), latest = new Map(known.map(c => [c.id, c]));
  const gone = Map.groupBy(known.filter(c => !after.has(key(c)) && latest.get(c.id) === c), uid);
  const moved = next.filter(c => !before.has(key(c))).map(c => gone.get(uid(c))?.pop());
  return [...known.filter(c => c.date < today), ...over.filter(c => !after.has(key(c)) && !moved.includes(c)), ...next].sort((a, b) => (order(a) < order(b) ? -1 : 1));
}

export function createCourses({ db, icsUrl, now = () => new Date(), fetchText = fetchCalendar, log = console.error }) {
  const status = () => db.get("status/courses") ?? { readAt: null, error: null };
  const report = doc => ({ type: "put", path: "status/courses", data: doc });

  async function update() {
    try {
      const events = parse(await fetchText(checkLink(icsUrl))), { date: today, time } = parisParts(now()), received = events.flatMap(e => toCourses(e, today)), docs = db.list("courses");
      const weeks = new Map(docs.map(d => [d.id, []]));
      for (const c of merge(docs.flatMap(d => d.courses), received, today, time)) {
        const monday = mondayOf(c.date);
        if (!weeks.has(monday)) weeks.set(monday, []);
        weeks.get(monday).push(c);
      }
      // Une semaine identique n'est pas réécrite par la base, les appareils ne la reçoivent donc pas à nouveau.
      db.write([...[...weeks].map(([monday, courses]) => (courses.length ? { type: "put", path: "courses/" + monday, data: { courses } } : { type: "remove", path: "courses/" + monday })),
        report({ readAt: now().toISOString(), error: null })]);
    } catch (e) {
      const known = e instanceof ReadError, error = known ? e.message : "Lecture du calendrier impossible.";
      try {
        const before = status();
        if (before.error !== error) log(known ? `Cours : ${error}` : `Cours : ${e.name}`);
        db.write([report({ ...before, error })]);
      } catch (failure) { log(`Cours, état non enregistré : ${failure.name}`); }
    }
  }

  let running = null, last = -Infinity;
  const read = () => (running ??= (last = now().getTime(), update()).finally(() => { running = null; }));
  return {
    read,
    // À la demande : une lecture par minute au plus.
    refresh: () => running ?? (now().getTime() - last < PAUSE ? Promise.resolve() : read()),
  };
}
