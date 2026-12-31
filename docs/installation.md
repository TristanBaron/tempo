# Installer Tempo

Ce guide utilise TrueNAS, version 24.10 ou plus récente. Avec Docker Compose seul, le même fichier convient aussi : adapter le chemin des données, puis lancer `docker compose up -d`.

> Le serveur gère la connexion par mot de passe, la synchronisation entre appareils, la lecture de l'emploi du temps et l'ouverture de l'app sans réseau. La réception des menus et les sauvegardes automatiques n'existent pas encore. Pour garder une copie des données, arrêter l'app, puis copier leur dossier.

## Installation

1. Créer le dossier des données, réservé à l'utilisateur 568 du conteneur. Remplacer `POOL` par le nom du pool.

   ```bash
   sudo mkdir -p /mnt/POOL/tempo/data
   sudo chown 568:568 /mnt/POOL/tempo/data
   sudo chmod 700 /mnt/POOL/tempo/data
   ```

2. Créer la clé qui protégera l'envoi des menus, et la garder dans un gestionnaire de mots de passe.

   ```bash
   openssl rand -hex 32
   ```

3. Dans TrueNAS : Apps > Discover Apps > ⋮ > Install via YAML, nom `tempo`. Coller ce contenu, remplacer les quatre repères du tableau, puis enregistrer. C'est le fichier [`deploy/docker-compose.yaml`](../deploy/docker-compose.yaml).

   ```yaml
   # Remplacer POOL, ADRESSE_DE_TEMPO, la clé et le lien sur le serveur, jamais dans le dépôt.
   services:
     tempo:
       image: ghcr.io/tristanbaron/tempo:nas
       user: "568:568"
       restart: unless-stopped
       init: true
       environment:
         TZ: Europe/Paris
         PUBLIC_URL: https://ADRESSE_DE_TEMPO
         MENUS_KEY: REMPLACER_PAR_LA_CLE
         ICS_URL: REMPLACER_PAR_LE_LIEN
       ports:
         - "30095:8080"
       volumes:
         - /mnt/POOL/tempo/data:/data
   ```

   | Repère | À mettre à la place |
   |---|---|
   | `ADRESSE_DE_TEMPO` | L'adresse de l'app, sans `https://`, par exemple `tempo.example.org` |
   | `REMPLACER_PAR_LA_CLE` | La clé de l'étape 2 |
   | `REMPLACER_PAR_LE_LIEN` | Le lien iCal de l'emploi du temps |
   | `POOL` | Le nom du pool, comme à l'étape 1 |

4. Placer un proxy HTTPS (nginx, par exemple) devant `http://IP_LOCALE_DU_SERVEUR:30095`.

5. Ouvrir `/api/health` à l'adresse choisie. La réponse attendue est `{"ok":true}`.

6. Choisir le mot de passe, de 12 caractères au moins. Dans TrueNAS : Apps > `tempo` > Workloads > icône Shell, puis :

   ```bash
   node server/cli.js mot-de-passe
   ```

   Avec Docker Compose : `docker compose exec tempo node server/cli.js mot-de-passe`.

   Rien ne s'affiche pendant la saisie. La même commande permet de le changer plus tard : tous les appareils sont alors déconnectés.

7. Ouvrir l'app à son adresse et se connecter.

## Variables

| Variable | Rôle |
|---|---|
| `PUBLIC_URL` | Adresse HTTPS exacte de l'app, avec le port s'il n'est pas le 443. Les demandes venant d'une autre adresse sont refusées |
| `MENUS_KEY` | Clé d'envoi des menus, 32 caractères au minimum |
| `ICS_URL` | Lien iCal de l'emploi du temps, en `https` ou `webcal`. Il donne accès au calendrier : le garder secret. Lu au démarrage puis toutes les 15 minutes |
| `TZ` | Fuseau horaire du conteneur. L'app affiche toujours l'heure de Paris |
| `PORT` | Port dans le conteneur, 8080 par défaut |
| `DATA_DIR` | Dossier des données dans le conteneur, `/data` par défaut |

Ces valeurs se règlent sur le serveur. Elles ne doivent jamais être ajoutées au dépôt.

Le proxy doit transmettre l'adresse du visiteur dans `X-Forwarded-For`. Sans elle, tous les essais de connexion ratés comptent pour une seule adresse.

## Sur le téléphone

L'adresse doit être en `https` : sans cela, le navigateur ne garde pas la connexion et refuse l'ouverture hors ligne.

- **iPhone :** ouvrir l'adresse dans Safari, puis Partager > Sur l'écran d'accueil. Activer « Ouvrir comme app web » si ce choix apparaît, puis toucher Ajouter. Ouvrir ensuite Tempo depuis son icône, et s'y connecter si le mot de passe est demandé : l'app installée a ses propres données, séparées de Safari.
- **Android :** ouvrir l'adresse dans Chrome, puis menu ⋮ > Installer et créer un raccourci > Installer. Le nom du menu change selon la version de Chrome.

Après cette première ouverture, l'app marche sans réseau. Une nouvelle version se télécharge en arrière-plan et s'applique une fois l'app fermée puis rouverte.

## Mise à jour

L'étiquette `:nas` désigne toujours la dernière image publiée depuis la branche `nas`. Le serveur garde pourtant celle qu'il a déjà téléchargée. Pour obtenir la nouvelle :

- **TrueNAS :** la recherche se fait une fois par jour. Quand une mise à jour est signalée pour `tempo`, choisir Application Info > ⋮ > Update. Pour ne pas attendre, arrêter l'app, supprimer son image dans Configuration > Manage Container Images, puis redémarrer l'app.
- **Docker Compose :** `docker compose pull`, puis `docker compose up -d`.

Pour figer une version, remplacer `nas` par un numéro de fabrication dans la configuration de l'app. Il se lit dans l'onglet Actions du dépôt : « Image #12 » donne `ghcr.io/tristanbaron/tempo:12`. Seule une fabrication réussie publie une image. Un numéro plus ancien permet de revenir en arrière. Il n'y a pas d'étiquette `latest`.

Les données sont conservées dans tous les cas.

## Utiliser sa propre copie

Après un fork, l'automatisation publie l'image sous `ghcr.io/COMPTE/tempo`, avec le nom du compte **en minuscules**, comme Docker l'exige. Pour cela, copier aussi la branche `nas` au moment du fork (décocher « Copy the main branch only »), autoriser les workflows dans l'onglet Actions de la copie, puis envoyer une modification sur cette branche.

L'image est privée au départ. La rendre publique dans ses réglages sur GitHub, ce qui est définitif, ou enregistrer un accès dans TrueNAS : Apps > Configuration > Sign-in to a Docker registry, avec `https://ghcr.io` et un jeton GitHub classique limité à `read:packages`.
