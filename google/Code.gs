/**
 * Ma semaine : recopie l'emploi du temps (iCal) dans l'agenda Google « Cours ».
 * 1. Colle ton lien ci-dessous.  2. Exécute install() une seule fois.
 */
const LIEN = "COLLE_TON_LIEN_ICI";

const TAG = "ICS_UID";
const DUREE_MAX = 4 * 60 * 1000; // Google coupe un script après 6 minutes.

function install() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("CALENDAR_ID");
  if (!id || !CalendarApp.getCalendarById(id)) {
    const calendar = CalendarApp.createCalendar("Cours");
    calendar.setTimeZone("Europe/Paris");
    props.setProperty("CALENDAR_ID", calendar.getId());
  }
  props.deleteProperty("LAST_FEED");
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "sync")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sync").timeBased().everyMinutes(15).create();
  sync();
}

function sync() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    syncCalendar();
  } finally {
    lock.releaseLock();
  }
}

function syncCalendar() {
  const begun = Date.now();
  const response = UrlFetchApp.fetch(LIEN, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("Lecture du calendrier impossible : code " + response.getResponseCode());
  const events = parseIcs(response.getContentText());

  // Rien n'a changé depuis le dernier passage du jour : on économise le quota Google.
  const today = new Date(parisToUtc(...parisDay(Date.now()), 0, 0));
  const props = PropertiesService.getScriptProperties();
  const print = Utilities.base64Encode(Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5, today.getTime() + JSON.stringify(events), Utilities.Charset.UTF_8));
  if (props.getProperty("LAST_FEED") === print) return;

  const calendar = CalendarApp.getCalendarById(props.getProperty("CALENDAR_ID"));
  if (!calendar) throw new Error("Agenda « Cours » introuvable : relance install().");
  const incoming = events.filter(e => e.end > today.getTime());
  const handles = {};
  const existing = [];
  calendar.getEvents(today, new Date(today.getTime() + 500 * 864e5)).forEach(event => {
    const uid = event.getTag(TAG);
    if (!uid) return;
    handles[uid] = event;
    existing.push({
      uid, start: event.getStartTime().getTime(), end: event.getEndTime().getTime(), allDay: event.isAllDayEvent(),
      title: event.getTitle(), location: event.getLocation(), description: event.getDescription(),
    });
  });
  if (existing.length && !incoming.length) throw new Error("Calendrier reçu vide : aucun cours supprimé par sécurité.");

  const { add, update, remove } = diffEvents(existing, incoming);
  const jobs = [
    ...update.map(e => () => applyUpdate(handles[e.uid], e)),
    ...remove.map(e => () => handles[e.uid].deleteEvent()),
    ...add.map(e => () => createEvent(calendar, e)),
  ];
  for (const job of jobs) {
    if (Date.now() - begun > DUREE_MAX) return; // La suite se fera au prochain passage.
    job();
  }
  props.setProperty("LAST_FEED", print);
  Logger.log(`${add.length} ajout(s), ${update.length} modification(s), ${remove.length} suppression(s)`);
}

function createEvent(calendar, e) {
  const options = { location: e.location, description: e.description };
  const event = e.allDay
    ? calendar.createAllDayEvent(e.title, new Date(e.start), new Date(e.end), options)
    : calendar.createEvent(e.title, new Date(e.start), new Date(e.end), options);
  event.setTag(TAG, e.uid);
}

function applyUpdate(event, e) {
  if (event.getTitle() !== e.title) event.setTitle(e.title);
  if (event.getLocation() !== e.location) event.setLocation(e.location);
  if (event.getDescription() !== e.description) event.setDescription(e.description);
  if (e.allDay) event.setAllDayDates(new Date(e.start), new Date(e.end));
  else event.setTime(new Date(e.start), new Date(e.end));
}

function diffEvents(existing, incoming) {
  const before = new Map(existing.map(e => [e.uid, e]));
  const after = new Set(incoming.map(e => e.uid));
  const same = (a, b) => ["start", "end", "allDay", "title", "location", "description"].every(k => a[k] === b[k]);
  return {
    add: incoming.filter(e => !before.has(e.uid)),
    update: incoming.filter(e => before.has(e.uid) && !same(before.get(e.uid), e)),
    remove: existing.filter(e => !after.has(e.uid)),
  };
}

function parseIcs(text) {
  const body = text.trim();
  if (!body.startsWith("BEGIN:VCALENDAR") || !body.endsWith("END:VCALENDAR")) throw new Error("Le lien n'a pas renvoyé un calendrier complet.");
  const events = [];
  let current = null;
  for (const line of body.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT") { events.push(toEvent(current)); current = null; }
    else if (current) {
      const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/);
      if (m) current[m[1]] = { params: m[2], value: m[3] };
    }
  }
  // Un même identifiant peut revenir pour plusieurs séances.
  const seen = {};
  events.forEach(e => {
    seen[e.uid] = (seen[e.uid] || 0) + 1;
    if (seen[e.uid] > 1) e.uid += "#" + seen[e.uid];
  });
  return events;
}

function toEvent(raw) {
  const text = key => (raw[key] ? raw[key].value : "")
    .replace(/\\([nN,;\\])/g, (_, c) => (c.toLowerCase() === "n" ? "\n" : c)).trim();
  if (!raw.UID || !raw.DTSTART) throw new Error("Calendrier illisible : cours sans identifiant ou sans date.");
  const start = parseTime(raw.DTSTART.value);
  const allDay = !raw.DTSTART.value.includes("T");
  return {
    uid: raw.UID.value, start, end: raw.DTEND ? parseTime(raw.DTEND.value) : start + (allDay ? 864e5 : 36e5), allDay,
    title: text("SUMMARY") || "Cours", location: text("LOCATION"),
    // La date d'export change à chaque lecture : la garder modifierait tous les cours à chaque passage.
    description: text("DESCRIPTION").replace(/\(Export[^)]*\)/gi, "").trim(),
  };
}

function parseTime(value) {
  const m = value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z?))?$/);
  if (!m) throw new Error("Calendrier illisible : date inconnue " + value);
  const [y, mo, d, h, mi] = m.slice(1, 6).map(x => Number(x || 0));
  return m[6] ? Date.UTC(y, mo - 1, d, h, mi) : parisToUtc(y, mo, d, h, mi);
}

// Heure d'été européenne : du dernier dimanche de mars au dernier dimanche d'octobre, à 1 h UTC.
function parisOffset(utc) {
  const year = new Date(utc).getUTCFullYear();
  const lastSunday = month => {
    const d = new Date(Date.UTC(year, month + 1, 0, 1));
    return d.getTime() - d.getUTCDay() * 864e5;
  };
  return utc >= lastSunday(2) && utc < lastSunday(9) ? 72e5 : 36e5;
}
function parisToUtc(y, mo, d, h, mi) {
  const local = Date.UTC(y, mo - 1, d, h, mi);
  return local - parisOffset(local - 36e5);
}
function parisDay(utc) {
  const d = new Date(utc + parisOffset(utc));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
}
