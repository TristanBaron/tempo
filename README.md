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

Tempo est un projet personnel en cours de développement. L'app se connecte à son serveur, garde une copie des données sur l'appareil et envoie les modifications au retour du réseau. Il reste à changer un plat pour un autre et à sauvegarder :

- [x] Image Docker testée et publiée automatiquement
- [x] Connexion, stockage et synchronisation
- [x] Installation sur téléphone et ouverture sans réseau
- [x] Lecture de l'emploi du temps depuis un lien iCal
- [x] Réception de menus préparés par une tâche planifiée
- [ ] Plats de remplacement
- [ ] Sauvegardes et restauration

Les menus restent vides tant que la [tâche planifiée](docs/installation.md#menus-de-la-semaine) n'est pas réglée. **Il n'y a pas encore de sauvegarde automatique.**

## Technique

- **App** : HTML, CSS et modules JavaScript natifs, sans framework ni compilation.
- **Serveur** : Node.js, sans dépendance à l'exécution.
- **Données** : SQLite, dans un dossier conservé hors du conteneur.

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

Les données vont dans le dossier `data/`, ignoré par Git. Utiliser Chrome : sans `https`, Safari peut ne pas garder la connexion.

## Héberger Tempo

L'image Docker est `ghcr.io/tristanbaron/tempo:nas`. Il faut aussi une adresse en `https`. Le [guide d'installation](docs/installation.md) détaille la mise en place sur TrueNAS, valable dans l'ensemble pour tout serveur avec Docker Compose.

## À savoir

La détection du gluten et du lactose repose sur le nom des ingrédients. C'est une aide, pas une garantie : elle ne remplace ni la lecture des étiquettes, ni un avis médical.

## Police

[Google Sans](https://github.com/googlefonts/googlesans) est distribuée avec l'app sous licence SIL Open Font License 1.1, reproduite dans [`app/fonts/OFL.txt`](app/fonts/OFL.txt).
