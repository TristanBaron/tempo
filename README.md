# Tempo

**Cours, repas, sport et tâches d'une semaine d'étudiant, réunis dans une seule app à héberger chez soi.**

![Accueil de Tempo : le cours en cours, la journée, les tâches et les repas à venir](docs/images/accueil.png)

*Captures réalisées avec des données fictives.*

## Fonctions

- **Accueil** : ce qui se passe maintenant, le reste de la journée et les tâches à faire.
- **Semaine** : un calendrier par jour, sur 5 jours, le week-end ou 7 jours. Les repas se placent autour des cours et du sport.
- **Repas** : menus de la semaine, recettes, calories, favoris et échanges entre jours. Les plats contenant du gluten ou du lactose sont signalés.
- **Courses** : liste calculée depuis les recettes, classée par rayon, à cocher.
- **Sport** : séances types à placer dans la semaine, répétables, avec une alerte si elles chevauchent un cours.
- **Tâches** : ajout rapide, date facultative, retards mis en avant.

![Vue Semaine : cours, séance de sport et repas sur sept jours](docs/images/semaine.png)

L'interface est en français et pensée d'abord pour le téléphone.

## État du projet

Tempo est un projet personnel en cours de développement. L'interface existe et fonctionne avec le stockage de sa première version. Le serveur qui permettra de l'héberger soi-même est en construction :

- [x] Image Docker testée et publiée automatiquement
- [ ] Connexion, stockage et synchronisation
- [ ] Installation sur téléphone et utilisation hors ligne
- [ ] Lecture de l'emploi du temps depuis un lien iCal
- [ ] Réception de menus préparés par une tâche planifiée
- [ ] Sauvegardes et restauration

**Le conteneur ne sert pas encore l'app** : il répond seulement au contrôle de santé.

## Technique

- **App** : HTML, CSS et modules JavaScript natifs, sans framework ni compilation.
- **Serveur** : Node.js, sans dépendance à l'exécution.
- **Données** : SQLite, dans un dossier conservé hors du conteneur (à venir).

| Dossier | Contenu |
|---|---|
| `app/` | L'interface |
| `server/` | Le serveur |
| `tests/` | Tests de calcul, du serveur et de l'interface |
| `deploy/` | Exemple d'installation |
| `google/` | Script de la première version, qui copie un iCal dans Google Agenda |
| `prompts/` | Consigne utilisée pour composer les menus |

## Lancer le projet

Il faut Node.js 26 ou plus récent.

```bash
npm install
npx playwright install chromium
npm test
```

Pour démarrer le serveur sur `http://localhost:8080` :

```bash
node server/cli.js mot-de-passe
node server/main.js
```

Les données vont dans le dossier `data/`, ignoré par Git.

## Héberger Tempo

L'image Docker est `ghcr.io/tristanbaron/tempo`. Le [guide d'installation](docs/installation.md) détaille la mise en place sur TrueNAS, valable dans l'ensemble pour tout serveur avec Docker Compose.

## À savoir

La détection du gluten et du lactose repose sur le nom des ingrédients. C'est une aide, pas une garantie : elle ne remplace ni la lecture des étiquettes, ni un avis médical.
