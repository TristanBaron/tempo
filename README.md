# Ma semaine

App personnelle : cours, repas, sport et tâches. Elle tourne comme artefact Claude privé.

- `app/` : la page (HTML, CSS, modules JavaScript, sans compilation)
- `google/Code.gs` : script Google Apps Script qui recopie l'iCal dans l'agenda « Cours » toutes les 15 minutes
- `prompts/menus.md` : consigne de la tâche Claude du vendredi 11 h 45
- `tests/` : `npm test` (Node 22 et Playwright requis)

## Modifier l'app
Demander le changement à Claude, lancer les tests, puis mettre à jour les fichiers de `app/` dans l'artefact existant. Après un changement de `prompts/menus.md`, mettre aussi à jour la tâche planifiée, en y remplaçant l'identifiant et le lien de l'artefact.

Le vrai lien iCal reste uniquement dans le projet Google : ne jamais l'ajouter ici.
