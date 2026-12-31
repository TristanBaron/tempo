// Demandes au serveur. Une connexion qu'il a fermée entre-temps échoue aussitôt, sans que rien ne parte, surtout dans Safari au réveil :
// un seul nouvel essai en ouvre une autre. Répéter une demande déjà reçue ne double rien.
export function post(url, body = {}, { signal = AbortSignal.timeout(20e3), fetch = globalThis.fetch } = {}) {
  const send = async () => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  return send().catch(e => { if (signal.aborted) throw e; return send(); });
}
