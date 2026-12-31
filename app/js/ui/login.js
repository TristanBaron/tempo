// Connexion, sur tout l'écran à la première visite ou dans une fenêtre si la session a expiré.
import { button, closeDialog, closeIf, h, openDialog } from "./dom.js";

const post = (path, body) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(20e3) });

// onDone lance la synchronisation et renvoie l'état obtenu.
function form(onDone, ...more) {
  const error = h("p", { className: "alert", role: "alert" });
  const input = h("input", { id: "password", type: "password", autocomplete: "current-password", required: true, enterKeyHint: "go" });
  const submit = h("button", { className: "primary" }, "Se connecter");
  async function attempt() {
    try {
      const r = await post("/api/login", { password: input.value });
      if (!r.ok) return (await r.json().catch(() => null))?.error ?? "Connexion impossible pour le moment. Réessaie plus tard.";
    } catch { return "Serveur injoignable. Vérifie ton réseau et réessaie."; }
    const { state } = await onDone();
    return state === "login" ? "Ton navigateur n'a pas gardé la connexion. Ouvre l'app avec son adresse en https." : "";
  }
  return h("form", { id: "login", onsubmit: async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true; submit.textContent = "Connexion…"; error.textContent = "";
    error.textContent = await attempt();
    submit.disabled = false; submit.textContent = "Se connecter";
    if (error.textContent) input.select();
  } },
  // Nom fixe et caché : le gestionnaire de mots de passe sait ainsi quoi enregistrer.
  h("input", { type: "text", autocomplete: "username", value: "tempo", hidden: true, readOnly: true }),
  h("div", { className: "field" }, h("label", { htmlFor: "password" }, "Mot de passe"), input), error, h("div", { className: "actions" }, submit, more));
}

export const loginScreen = onDone => h("section", { className: "panel pad login" }, h("h2", {}, "Connexion"), form(onDone));

export function openLogin(onDone) {
  const token = openDialog(h("h2", {}, "Reconnecte-toi"), h("p", { className: "note", style: "margin-bottom:18px" }, "Ta session a expiré. Tes modifications sont gardées sur cet appareil et partiront ensuite."),
    form(async () => { const status = await onDone(); if (status.state !== "login") closeIf(token); return status; }, button("Plus tard", closeDialog)));
  document.getElementById("password").focus();
}

// Ferme la session sur le serveur. Renvoie un message en cas d'échec.
export async function endSession(everywhere) {
  try {
    const r = await post(everywhere ? "/api/logout-all" : "/api/logout");
    return r.ok ? "" : r.status === 401 ? "Reconnecte-toi d'abord." : "Déconnexion impossible pour le moment. Réessaie plus tard.";
  } catch { return "Il faut du réseau pour te déconnecter."; }
}
