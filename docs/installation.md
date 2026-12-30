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
   # Remplacer POOL, ADRESSE_DE_TEMPO et la clé sur le serveur, jamais dans le dépôt.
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
       ports:
         - "30095:8080"
       volumes:
         - /mnt/POOL/tempo/data:/data
   ```

4. Placer un proxy HTTPS (nginx, par exemple) devant `http://IP_LOCALE_DU_SERVEUR:30095`.

5. Ouvrir `/api/health` à l'adresse choisie. La réponse attendue est `{"ok":true}`.

## Variables

| Variable | Rôle |
|---|---|
| `PUBLIC_URL` | Adresse HTTPS de l'app (utilisée dans une prochaine version) |
| `MENUS_KEY` | Clé d'envoi des menus, 32 caractères au minimum |
| `PORT` | Port dans le conteneur, 8080 par défaut |

Ces valeurs se règlent sur le serveur. Elles ne doivent jamais être ajoutées au dépôt.

## Mise à jour

Chaque image publiée porte un numéro, visible dans l'onglet Actions du dépôt : « Image #12 » donne `ghcr.io/tristanbaron/tempo:12`. Changer ce numéro dans la configuration de l'app installe la version voulue. Remettre l'ancien permet de revenir en arrière. Les données sont conservées.

## Utiliser sa propre copie

Après un fork, l'automatisation publie l'image sous `ghcr.io/COMPTE/tempo`, avec le nom du compte **en minuscules**, comme Docker l'exige. Si l'image est privée, enregistrer un accès dans TrueNAS : Apps > Configuration > Sign-in to a Docker registry, avec `https://ghcr.io` et un jeton GitHub classique limité à `read:packages`.
