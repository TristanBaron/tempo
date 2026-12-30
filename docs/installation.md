# Installer Tempo

Ce guide utilise TrueNAS. Avec Docker Compose seul, le même fichier convient aussi : adapter le chemin des données, puis lancer `docker compose up -d`.

> Le serveur est en construction : pour l'instant, il répond seulement au contrôle de santé.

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

3. Dans TrueNAS : Apps > Discover Apps > ⋮ > Install via YAML, nom `tempo`. Coller ce contenu, puis remplacer `POOL`, `ADRESSE_DE_TEMPO` et `REMPLACER_PAR_LA_CLE`. C'est le fichier [`deploy/docker-compose.yaml`](../deploy/docker-compose.yaml).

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

4. Placer un proxy HTTPS (nginx, par exemple) devant `http://IP_LOCALE_DU_SERVEUR:30095`.

5. Ouvrir `/api/health` à l'adresse choisie. La réponse attendue est `{"ok":true}`.

6. Choisir le mot de passe. Dans TrueNAS : Apps > `tempo` > Workloads > icône du shell, puis :

   ```bash
   node server/cli.js mot-de-passe
   ```

   Rien ne s'affiche pendant la saisie. La même commande permet de le changer plus tard : tous les appareils sont alors déconnectés.

## Variables

| Variable | Rôle |
|---|---|
| `PUBLIC_URL` | Adresse HTTPS exacte de l'app. Les demandes venant d'une autre adresse sont refusées |
| `MENUS_KEY` | Clé d'envoi des menus, 32 caractères au minimum |
| `ICS_URL` | Lien iCal de l'emploi du temps, en `https` ou `webcal`. Il donne accès au calendrier : le garder secret. Lu au démarrage puis toutes les 15 minutes |
| `PORT` | Port dans le conteneur, 8080 par défaut |
| `DATA_DIR` | Dossier des données dans le conteneur, `/data` par défaut |

Ces valeurs se règlent sur le serveur. Elles ne doivent jamais être ajoutées au dépôt.

Le proxy doit transmettre l'adresse du visiteur dans `X-Forwarded-For`. Sans elle, tous les essais de connexion ratés comptent pour une seule adresse.

## Sur le téléphone

L'adresse doit être en `https` : sans cela, le navigateur refuse l'ouverture hors ligne.

- **iPhone :** ouvrir l'adresse dans Safari, puis Partager > Sur l'écran d'accueil. Ouvrir ensuite Tempo depuis son icône et s'y connecter une fois : l'app installée a sa propre session.
- **Android :** ouvrir l'adresse dans Chrome, puis menu > Installer l'application.

Après cette première connexion, l'app s'ouvre sans réseau. Une nouvelle version se télécharge en arrière-plan et s'applique une fois l'app fermée puis rouverte.

## Mise à jour

Chaque image publiée porte un numéro, visible dans l'onglet Actions du dépôt : « Image #12 » donne `ghcr.io/tristanbaron/tempo:12`. Changer ce numéro dans la configuration de l'app installe la version voulue. Remettre l'ancien permet de revenir en arrière. Les données sont conservées.

## Utiliser sa propre copie

Après un fork, l'automatisation publie l'image sous `ghcr.io/COMPTE/tempo`, avec le nom du compte **en minuscules**, comme Docker l'exige. Si l'image est privée, enregistrer un accès dans TrueNAS : Apps > Configuration > Sign-in to a Docker registry, avec `https://ghcr.io` et un jeton GitHub classique limité à `read:packages`.
