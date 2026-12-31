# Installer Tempo

Ce guide utilise TrueNAS, version 24.10 ou plus récente. Avec Docker Compose seul, le même fichier convient aussi : adapter le chemin des données, puis lancer `docker compose up -d`.

> Le serveur gère la connexion par mot de passe, la synchronisation entre appareils, la lecture de l'emploi du temps, la réception des menus, l'ouverture de l'app sans réseau et une [copie des données chaque nuit](#sauvegardes).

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

4. Placer un proxy HTTPS devant `http://IP_LOCALE_DU_SERVEUR:30095`. Avec nginx, adapter dans cette règle les deux adresses et les chemins du certificat :

   ```nginx
   server {
       listen 443 ssl;
       server_name ADRESSE_DE_TEMPO;
       ssl_certificate /chemin/du/certificat.pem;
       ssl_certificate_key /chemin/de/la/cle.pem;

       location / {
           proxy_pass http://IP_LOCALE_DU_SERVEUR:30095;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       }
   }
   ```

   Vérifier la règle avec `sudo nginx -t`, puis l'appliquer avec `sudo nginx -s reload`. Quel que soit le proxy :

   - Transmettre l'adresse du visiteur dans `X-Forwarded-For`. Sans elle, tous les essais de connexion ratés comptent pour une seule adresse.
   - Donner à l'app sa propre adresse. Un sous-dossier, comme `example.org/tempo`, ne marche pas.
   - Ne pas ouvrir le port 30095 sur Internet : seul le proxy s'en sert.

5. Ouvrir `/api/health` à l'adresse choisie. La réponse attendue est `{"ok":true}`. Sinon, voir [En cas de problème](#en-cas-de-problème).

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

## Menus de la semaine

Une tâche planifiée de Claude compose les menus et les envoie à Tempo. Le serveur les contrôle et n'enregistre rien si une règle n'est pas respectée. Il n'utilise pas l'API de Claude.

1. Dans Tempo, remplir Réglages > Critères des repas. Sans eux, le serveur refuse les menus.
2. Sur claude.ai/code, ouvrir les réglages de l'environnement cloud, puis :
   - **Network access** : choisir **Limited** et ajouter l'adresse de Tempo dans **Allowed domains**, sans `https://`.
   - **Network secrets** > **Add secret** : la même adresse dans **Allowed websites**, `X-Tempo-Key` dans **Header name**, **Prefix** vide, et la valeur de `MENUS_KEY` dans **Value**. Claude ne voit pas cette clé. Ne pas la mettre dans les variables d'environnement, qu'il peut lire.
3. Créer la tâche planifiée avec cet environnement et le texte de [`prompts/menus.md`](../prompts/menus.md), en remplaçant `ADRESSE_DE_TEMPO`.

La clé permet de lire les critères, les séances de sport et les menus récents, et de remplir une semaine vide. Elle n'ouvre ni les tâches, ni les pesées, ni un menu déjà enregistré.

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

## Sauvegardes

Chaque nuit après 3 h, le serveur copie toute la base dans le sous-dossier `sauvegardes` des données. Les 14 dernières copies sont gardées, une par jour, sous le nom `tempo-AAAA-MM-JJ.db`. Si l'app était arrêtée la nuit, la copie se fait au démarrage. Le journal l'annonce : « Sauvegarde faite : … ».

Ces copies protègent d'une erreur ou d'une base abîmée, pas d'une panne des disques ni d'un dossier effacé, puisqu'elles sont au même endroit. Dans TrueNAS, ajouter une tâche d'instantanés périodiques sur le jeu de données qui contient le dossier, et si possible une copie vers un autre appareil. Elles contiennent les données personnelles de l'app : ne pas les partager.

Pour revenir à une copie :

1. Ouvrir le Shell de l'app, comme à l'étape 6 de l'installation, et choisir la copie :

   ```bash
   node server/cli.js sauvegardes
   ```

2. La préparer, avec son nom. Elle est contrôlée, et rien ne change encore :

   ```bash
   node server/cli.js restaurer tempo-AAAA-MM-JJ.db
   ```

3. Arrêter puis démarrer l'app. Le journal affiche « Restauration faite. »

Tout ce qui a été enregistré après la copie disparaît de l'app, sauf les modifications faites hors ligne et pas encore envoyées. Les appareils rechargent tout d'eux-mêmes. Le mot de passe ne change pas, et un appareil déconnecté le reste.

La base remplacée est gardée dans `sauvegardes`, sous le nom `avant-restauration-…`. La même commande permet d'y revenir. Elle n'est jamais effacée automatiquement.

## Utiliser sa propre copie

Après un fork, l'automatisation publie l'image sous `ghcr.io/COMPTE/tempo`, avec le nom du compte **en minuscules**, comme Docker l'exige. Pour cela, copier aussi la branche `nas` au moment du fork (décocher « Copy the main branch only »), autoriser les workflows dans l'onglet Actions de la copie, puis envoyer une modification sur cette branche.

L'image est privée au départ. La rendre publique dans ses réglages sur GitHub, ce qui est définitif, ou enregistrer un accès dans TrueNAS : Apps > Configuration > Sign-in to a Docker registry, avec `https://ghcr.io` et un jeton GitHub classique limité à `read:packages`. Avec Docker Compose, le même jeton sert de mot de passe à `docker login ghcr.io`.

## En cas de problème

Le journal du serveur aide à trouver la cause. Dans TrueNAS : Apps > `tempo` > Workloads > icône View Logs. Avec Docker Compose : `docker compose logs tempo`. Si l'installation elle-même échoue, TrueNAS écrit la raison dans `/var/log/app_lifecycle.log`.

Pour corriger la configuration : Apps > `tempo` > Edit dans TrueNAS. Avec Docker Compose, modifier le fichier, puis relancer `docker compose up -d`.

| Ce qu'on voit | Cause | Que faire |
|---|---|---|
| L'installation échoue avec `manifest unknown` ou `not found` | L'étiquette de l'image n'existe pas | Vérifier la ligne `image` : `:nas`, ou le numéro d'une fabrication réussie |
| L'installation échoue avec `denied`, `unauthorized` ou `403 Forbidden` | L'image est privée, ou son nom est mal écrit | Vérifier le nom. Pour une image privée, voir [Utiliser sa propre copie](#utiliser-sa-propre-copie) |
| L'app ne démarre pas, et le journal contient `unable to open database file` | L'utilisateur 568 n'a pas accès au dossier des données | Vérifier le chemin dans `volumes`, puis relancer les commandes de l'étape 1. Si le dossier contient déjà des fichiers, utiliser `chown -R` |
| nginx affiche `502 Bad Gateway` | Il ne joint pas le serveur | Vérifier que l'app est démarrée, puis l'adresse et le port dans `proxy_pass` |
| « Le serveur refuse cette adresse. PUBLIC_URL doit être exactement https://… dans sa configuration. » | `PUBLIC_URL` est mal recopié. Le journal le signale aussi : « Adresse refusée : "…" au lieu de "…" (PUBLIC_URL). » Un repère `ADRESSE_DE_TEMPO` oublié y apparaît dès le démarrage | Mettre dans `PUBLIC_URL` l'adresse donnée par le message |
| « Sauvegarde impossible (…). » dans le journal | Le disque est plein, ou l'utilisateur 568 ne peut pas écrire dans le dossier | Libérer de la place ou relancer les commandes de l'étape 1. L'essai suivant a lieu dans les 15 minutes |
| « Aucun mot de passe n'est défini. » | Le mot de passe n'a pas encore été choisi | Suivre l'étape 6 |
| « Lien des cours non configuré. » | `ICS_URL` est absent ou vide | Ajouter le lien iCal |
| « Lien des cours invalide. » | `ICS_URL` contient encore `REMPLACER_PAR_LE_LIEN`, ou le début du lien manque | Recopier tout le lien, avec `https://` ou `webcal://` |
| « Calendrier injoignable. » | Le site du calendrier est en panne, ou le serveur n'a pas accès à Internet | Ouvrir le lien dans un navigateur. S'il marche, vérifier le réseau du serveur |
| « Lecture du calendrier impossible : code 404. », ou un autre code | Le site refuse le lien : il est mal recopié ou il a expiré | Vérifier le lien, ou en demander un nouveau |
| « Calendrier illisible : cours répétés non pris en charge. » | Le calendrier contient des événements qui se répètent, comme « tous les lundis » | Utiliser l'export de l'emploi du temps, où chaque séance est écrite à part |

Une lecture ratée n'efface pas les cours déjà reçus. La suivante a lieu dans les 15 minutes, ou tout de suite avec Réglages > Mes cours > Actualiser.
