import { formatDay, mondayOf } from "../dates.js";
import { suggestKcal } from "../weight.js";
import { iconButton } from "./cards.js";
import { button, closeDialog, empty, h, openDialog, openForm, toast } from "./dom.js";
import { coursesNotice } from "./shared.js";
import { waitingText } from "./status.js";

const n = v => (v ?? "?").toLocaleString("fr-FR"); // un critère absent n'empêche pas d'ouvrir la page pour le remplir
const number = (name, label, value, min, max) => ({ name, label, value, type: "number", min, max, required: true });

const edit = (state, actions, s) => openForm("Critères des repas", [
  { name: "criteria", label: "Mes critères", type: "textarea", value: s.criteria, required: true },
  number("kcalMin", "Minimum par jour, en kcal", s.kcalMin, 1500, 6000), number("kcalTarget", "Cible par jour, en kcal", s.kcalTarget, 1500, 6000),
  number("kcalCrous", "Déjeuner au CROUS, en kcal", s.kcalCrous, 0, 2000), number("proteinTarget", "Protéines par jour, en grammes", s.proteinTarget, 30, 300),
  { name: "toleranceMax", label: "Un plat avec gluten ou lactose possible le week-end", type: "checkbox", value: s.toleranceMax > 0 },
  number("minutesWeekday", "Temps de cuisine en semaine, en minutes", s.minutesWeekday, 5, 240), number("minutesWeekend", "Temps de cuisine le week-end, en minutes", s.minutesWeekend, 5, 240),
  number("budgetMin", "Budget minimum par semaine, en euros", s.budgetMin, 0, 500), number("budgetMax", "Budget maximum par semaine, en euros", s.budgetMax, 0, 500),
  { name: "equipment", label: "Matériel, séparé par des virgules", value: s.equipment?.join(", "), required: true },
], (v, changed) => {
  const next = { ...state.settings, ...changed };
  if (next.kcalTarget < next.kcalMin) { toast(`La cible doit être au moins égale au minimum, ${n(next.kcalMin)} kcal.`); return false; }
  if (next.budgetMax < next.budgetMin) { toast(`Le budget maximum doit être au moins égal au minimum, ${next.budgetMin} €.`); return false; }
  if ("toleranceMax" in changed) changed.toleranceMax = +v.toleranceMax; // 1 ou 0 : en semaine, la tolérance est gardée pour le CROUS
  if ("equipment" in changed) changed.equipment = v.equipment.split(",").map(x => x.trim()).filter(Boolean);
  if (changed.equipment?.length === 0) { toast("Indique au moins un appareil de cuisine."); return false; }
  // Nouvelle cible : les pesées d'avant ne disent rien sur elle.
  if ("kcalTarget" in changed) changed.kcalChangedAt = state.today;
  return actions.save(st => st.merge("settings/meals", changed));
});

const weigh = (state, actions) => openForm("Noter mon poids", [
  { name: "date", label: "Date", type: "date", value: state.today, max: state.today, required: true }, { name: "kg", label: "Poids en kg", inputMode: "decimal", required: true },
], v => {
  const kg = Number(v.kg.replace(",", "."));
  if (!(kg >= 30 && kg <= 250)) { toast("Vérifie le poids saisi."); return false; }
  return actions.save(st => st.put("weights/" + v.date, { kg }));
});

const confirm = (title, text, action, onYes) => openDialog(h("h2", {}, title), h("p", {}, text),
  h("div", { className: "actions" }, button(action, onYes, { className: "primary" }), button("Annuler", closeDialog)));
const weighing = (actions, w) => h("div", { className: "ing weighing" }, h("span", {}, formatDay(w.date)), h("span", {}, h("strong", {}, `${n(w.kg)} kg`),
  iconButton("close", `Supprimer la pesée du ${formatDay(w.date)}`, () => confirm("Supprimer cette pesée ?", `${n(w.kg)} kg, ${formatDay(w.date)}.`, "Supprimer", async () => { if (await actions.save(s => s.remove("weights/" + w.date))) closeDialog(); }))));
const lost = n => (n ? ` ${waitingText(n)} : ${n > 1 ? "elles seront perdues" : "elle sera perdue"}.` : "");
const signOut = async actions => {
  const { pending } = await actions.sync();
  if (!pending) return actions.signOut(false);
  confirm("Te déconnecter ?", `Tout n'est pas encore envoyé.${lost(pending)}`, "Se déconnecter", () => actions.signOut(false));
};
const signOutAll = async actions => {
  const { pending } = await actions.sync();
  confirm("Déconnecter tous les appareils ?", `Le mot de passe sera redemandé partout, ici compris.${lost(pending)}`, "Tout déconnecter", () => actions.signOut(true));
};

export function render(root, state, actions) {
  const s = state.settings, weights = state.weights.map(w => ({ date: w.id, kg: w.kg })).sort((a, b) => b.date.localeCompare(a.date));
  const advice = s?.kcalTarget && suggestKcal(weights, s, state.today);
  const facts = s && [["Calories par jour", `${n(s.kcalMin)} minimum, ${n(s.kcalTarget)} visées`], ["Protéines par jour", `${n(s.proteinTarget)} g`], ["CROUS", `${n(s.kcalCrous)} kcal`],
    ["Gluten ou lactose", s.toleranceMax > 0 ? "Un plat le week-end" : "Aucun plat à la maison"], ["Cuisine", `${n(s.minutesWeekday)} min, ${n(s.minutesWeekend)} le week-end`], ["Budget", `${n(s.budgetMin)} à ${n(s.budgetMax)} €`]];
  root.replaceChildren(h("div", { className: "lists" },
    h("section", {}, h("div", { className: "head" }, h("h2", {}, "Critères des repas"), button(s ? "Modifier" : "Renseigner", () => edit(state, actions, s ?? {}))),
      s ? h("div", { className: "panel pad" }, h("dl", { className: "facts" }, facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))), h("p", { className: "pre" }, s.criteria), h("p", { className: "note" }, `Matériel : ${s.equipment?.join(", ") || "?"}. Les changements s'appliquent aux prochains menus.`))
        : empty("Aucun critère enregistré.")),
    h("div", {},
      h("section", {}, h("div", { className: "head" }, h("h2", {}, "Mon poids"), button("Noter mon poids", () => weigh(state, actions))),
        h("div", { className: "panel pad" }, advice && h("p", {}, advice.reason),
        advice?.change ? button(`Passer à ${n(s.kcalTarget + advice.change)}, soit ${advice.change > 0 ? "+" : "−"}200 kcal par jour`,
          () => actions.save(st => st.patch("settings/meals", { kcalTarget: s.kcalTarget + advice.change, kcalChangedAt: state.today })), { className: "primary" }) : null,
        weights.slice(0, 8).map(w => weighing(actions, w)),
        weights.length > 8 && h("details", { id: "pesees" }, h("summary", {}, "Pesées plus anciennes"), weights.slice(8).map(w => weighing(actions, w))))),
      h("section", { style: "margin-top:26px" }, h("div", { className: "head" }, h("h2", {}, "Mes cours"), button("Actualiser", actions.refreshCourses)), coursesNotice(state, mondayOf(state.today))),
      h("section", { style: "margin-top:26px" }, h("div", { className: "head" }, h("h2", {}, "Cet appareil")),
        h("p", { className: "note" }, state.offline ? "Tes données sont gardées ici pour marcher sans réseau. Te déconnecter les efface de cet appareil." : "Hors ligne indisponible sur ce navigateur."),
        h("div", { className: "actions" }, button("Se déconnecter", () => signOut(actions)), button("Déconnecter tous les appareils", () => signOutAll(actions)))))));
}
