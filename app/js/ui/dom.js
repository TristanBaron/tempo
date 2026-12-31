import { isDate } from "../dates.js";
import { icon } from "./icons.js";

// Petites briques d'affichage. Les textes passent toujours par des nœuds texte, jamais par du HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const dialog = document.getElementById("dialog"), note = document.getElementById("toast");
export const closeDialog = () => dialog.close();
let shown;
// Chaque fenêtre reçoit un jeton : une réponse tardive ne ferme que la fenêtre qui l'a demandée.
export const closeIf = token => { if (token === shown) dialog.close(); };
export function openDialog(...content) {
  dialog.replaceChildren(...content.filter(Boolean));
  dialog.querySelector("h2").id = "dialog-title";
  // Une fenêtre recouvre toute la page : les messages s'affichent dedans, juste au-dessus des boutons.
  show(""); // le précédent parlait d'autre chose
  const actions = [...dialog.querySelectorAll(".actions")].at(-1);
  if (actions) actions.before(note); else dialog.append(note);
  if (!dialog.open) {
    dialog.showModal();
    if (!where().step) history.pushState({ step: true }, "");
    here = where();
  }
  dialog.scrollTop = 0; typed = false;
  return (shown = {});
}
// Le retour du téléphone ferme la fenêtre avant de changer d'écran : l'ouvrir ajoute une étape à l'historique.
// Fermée autrement, cette étape reste : la fenêtre suivante la reprend, et un retour passe par-dessus.
const where = () => ({ step: !!history.state?.step, hash: location.hash });
let here = where();
addEventListener("popstate", () => {
  const from = here;
  here = where();
  if (dialog.open) closeDialog(); else if (from.step && !here.step && from.hash === here.hash) history.back();
});
// Toucher à côté ferme la fenêtre, sauf si une saisie a commencé. Son bord et ses marges ne comptent pas comme dehors.
let typed, pressed;
const outside = e => { const r = dialog.getBoundingClientRect(); return e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
dialog.addEventListener("input", e => { if (e.target.form) typed = true; });
dialog.addEventListener("pointerdown", e => { pressed = outside(e); }); // une sélection de texte peut finir dehors
dialog.addEventListener("click", e => { if (pressed && outside(e) && !typed) closeDialog(); });

// En-tête illustré d'une fenêtre, avec son bouton de fermeture.
export const cover = (art, title) => h("div", { className: "cover" }, art, h("h2", {}, title), h("button", { type: "button", className: "round shut", "aria-label": "Fermer", onclick: closeDialog }, icon("close")));

let timer;
const show = message => { clearTimeout(timer); note.textContent = message; };
export function toast(message) {
  show(message);
  // Dans une fenêtre, le message reste jusqu'à la correction ou la fermeture. Les boutons, poussés plus bas, restent visibles.
  if (dialog.open) for (const e of [note.nextElementSibling, note]) e?.scrollIntoView({ block: "nearest" }); else timer = setTimeout(show, 6000, "");
}
dialog.addEventListener("input", () => show(""));
dialog.addEventListener("close", () => { if (!dialog.open) { show(""); document.body.append(note); } });

// Sans limite, une année à 5 chiffres est acceptée. Les mêmes sont dans index.html.
const DATES = { min: "2000-01-01", max: "2099-12-31" };
// Contrôle refait ici : tous les navigateurs ne le font pas. Une date vide est acceptée.
export function checkDate(value, { min, max } = DATES) {
  const ok = !value || (isDate(value) && value >= min && value <= max);
  if (!ok) toast("Vérifie la date saisie.");
  return ok;
}
// Champs : {name, label, type, value, required, options, min, max}. true ferme la fenêtre.
// onSubmit reçoit toutes les valeurs, puis celles qui ont changé : un autre appareil a pu modifier le reste entre-temps.
export function openForm(title, fields, onSubmit) {
  fields = fields.map(f => (f.type === "date" ? { ...DATES, ...f } : f));
  const inputs = {};
  const rows = fields.map(f => {
    const id = "f-" + f.name;
    const input = f.options
      ? h("select", { id }, f.options.map(([value, text]) => h("option", { value, selected: value === f.value }, text)))
      : f.type === "textarea" ? h("textarea", { id, value: f.value ?? "", required: f.required })
      : h("input", { id, type: f.type ?? "text", required: f.required, min: f.min, max: f.max, step: f.step, inputMode: f.inputMode, autocomplete: "off",
          ...(f.type === "checkbox" ? { checked: !!f.value } : { value: f.value ?? "" }) });
    inputs[f.name] = input;
    const label = h("label", { htmlFor: id }, f.label);
    return f.type === "checkbox" ? h("div", { className: "field inline" }, input, label) : h("div", { className: "field" }, label, input);
  });
  const read = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === "checkbox" ? i.checked : i.type === "number" ? i.valueAsNumber : i.value.trim()]));
  const before = read(), save = h("button", { className: "primary" }, "Enregistrer");
  for (const f of fields) if (f.type === "date") before[f.name] = f.value ?? ""; // illisible, le navigateur l'a vidée : c'est déjà un changement
  const token = openDialog(h("h2", {}, title), h("form", {
    onsubmit: async e => {
      e.preventDefault();
      if (save.disabled || !fields.every(f => f.type !== "date" || checkDate(inputs[f.name].value, f))) return;
      const blank = fields.find(f => f.required && f.type !== "checkbox" && !inputs[f.name].value.trim()); // des espaces ne sont pas une réponse
      if (blank) return toast(`Remplis le champ « ${blank.label} ».`);
      save.disabled = true;
      const values = read(), changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => !Object.is(v, before[k])));
      if (await onSubmit(values, changed)) closeIf(token);
      save.disabled = false;
    },
  }, rows, h("div", { className: "actions" }, save, h("button", { type: "button", onclick: closeDialog }, "Annuler"))));
}

// À appeler dans un enregistrement : un élément supprimé ailleurs ne doit pas perdre une saisie en silence.
export function latest(list, id, name) {
  const item = list.find(x => x.id === id);
  if (!item) throw new Error(`Cette ${name} a été supprimée sur un autre appareil.`);
  return item;
}
export const button = (text, onclick, props = {}) => h("button", { type: "button", onclick, ...props }, text);
export const empty = text => h("p", { className: "empty" }, text);
