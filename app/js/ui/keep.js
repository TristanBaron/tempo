// Un nouvel affichage remplace tout l'écran : ce que l'utilisateur y a laissé est noté avant, puis retrouvé par son nom.
const nameOf = e => e.id || e.getAttribute("aria-label") || e.textContent;
const alike = (root, e) => [...root.querySelectorAll(e.tagName)].filter(x => nameOf(x) === nameOf(e));

export function remember(root) {
  const chosen = root.contains(document.activeElement) ? document.activeElement : null, rank = chosen && alike(root, chosen).indexOf(chosen);
  const open = [...root.querySelectorAll("details[open]")].map(e => e.id);
  const rows = [...root.querySelectorAll("[data-row]")].filter(e => e.scrollLeft).map(e => [e.dataset.row, e.scrollLeft]);
  return () => {
    for (const id of open) { const e = document.getElementById(id); if (e) e.open = true; }
    for (const [row, left] of rows) root.querySelector(`[data-row="${row}"]`)?.scrollTo({ left, behavior: "instant" });
    if (chosen) alike(root, chosen)[rank]?.focus({ preventScroll: true });
  };
}
