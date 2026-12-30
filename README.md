# Tempo

App personnelle : cours, repas, sport et tâches. Cette branche prépare la version hébergée sur un NAS.

- `app/` : la page (HTML, CSS, modules JavaScript, sans compilation)
- `server/` : le serveur Node, sans dépendance
- `Dockerfile` et `.github/workflows/image.yml` : à chaque envoi sur `main` ou `nas`, GitHub lance les tests puis publie l'image
- `deploy/truenas.yaml` : l'app TrueNAS
- `google/Code.gs` : script Google Apps Script de la première version, qui recopie l'iCal dans l'agenda « Cours »
- `prompts/menus.md` : consigne de la tâche du vendredi
- `tests/` : `npm install`, `npx playwright install chromium webkit`, puis `npm test`

Le vrai lien iCal, les clés et l'adresse du NAS ne vont jamais dans ce dépôt.

## Installer sur TrueNAS

Remplace `COMPTE` par ton nom GitHub **en minuscules**, même s'il contient des majuscules : Docker les refuse. L'automatisation fait déjà cette conversion de son côté.

1. Sur GitHub, onglet Actions, attends que « Image » soit au vert. L'image privée `ghcr.io/COMPTE/tempo` est alors publiée avec deux étiquettes : le nom de la branche et le numéro de fabrication.

2. Crée un jeton pour que le NAS puisse la lire : Settings > Developer settings > Personal access tokens > Tokens (classic), avec la seule permission `read:packages`. Il donne accès en lecture à tous tes paquets GitHub : garde-le dans ton gestionnaire de mots de passe, et note sa date d'expiration.

3. Dans TrueNAS : Apps > Configuration > Sign-in to a Docker registry > Add Registry.
   - URI : Other Registry, puis `https://ghcr.io`
   - Name : `GitHub`
   - Username : ton nom GitHub
   - Password : le jeton

4. Dans le shell de TrueNAS, crée le dossier des données. Remplace `POOL` par le nom de ton pool.

   ```bash
   sudo mkdir -p /mnt/POOL/tempo/data
   sudo chown 568:568 /mnt/POOL/tempo/data
   sudo chmod 700 /mnt/POOL/tempo/data
   ```

5. Crée la clé des menus et garde-la dans ton gestionnaire de mots de passe.

   ```bash
   openssl rand -hex 32
   ```

6. Apps > Discover Apps > ⋮ > Install via YAML, nom `tempo`. Colle `deploy/truenas.yaml` et remplace les repères.

7. Dans nginx, envoie l'adresse de Tempo vers `http://IP_LOCALE_DU_NAS:30095`, en HTTPS. `/api/health` doit répondre `{"ok":true}`.

## Mettre à jour

Dans TrueNAS, modifie l'app `tempo` et remplace l'étiquette à la fin de la ligne `image:` par le numéro affiché dans l'onglet Actions de GitHub, par exemple `ghcr.io/COMPTE/tempo:12` pour « Image #12 ». Pour revenir en arrière, remets le numéro précédent. Les données ne sont pas dans l'image.
