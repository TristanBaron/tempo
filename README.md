# Tempo

App personnelle : cours, repas, sport et tâches. Cette branche prépare la version hébergée sur un NAS.

- `app/` : la page (HTML, CSS, modules JavaScript, sans compilation)
- `server/` : le serveur Node, sans dépendance
- `deploy/truenas.yaml` : l'app TrueNAS
- `google/Code.gs` : script Google Apps Script de la première version, qui recopie l'iCal dans l'agenda « Cours »
- `prompts/menus.md` : consigne de la tâche du vendredi
- `tests/` : `npm install`, `npx playwright install chromium webkit`, puis `npm test`

Le vrai lien iCal, les clés et l'adresse du NAS ne vont jamais dans ce dépôt.

## Installer sur TrueNAS

Remplace `POOL` par le nom de ton pool. Les commandes se lancent dans le shell de TrueNAS, toujours avec le même compte.

1. Crée les dossiers. Seul `data` appartient à l'app (utilisateur 568).

   ```bash
   sudo mkdir -p /mnt/POOL/tempo/data
   sudo chown "$(id -u):$(id -g)" /mnt/POOL/tempo
   sudo chown 568:568 /mnt/POOL/tempo/data
   sudo chmod 700 /mnt/POOL/tempo/data
   ```

2. Crée une clé réservée à ce dépôt, puis affiche sa partie publique.

   ```bash
   ssh-keygen -t ed25519 -N "" -C tempo-nas -f /mnt/POOL/tempo/cle
   cat /mnt/POOL/tempo/cle.pub
   ```

   Sur GitHub : dépôt > Settings > Deploy keys > Add deploy key. Colle la ligne affichée et laisse « Allow write access » décoché.

3. Récupère le code. Remplace `COMPTE` par ton nom GitHub.

   ```bash
   cd /mnt/POOL/tempo
   git -c core.sshCommand="ssh -i /mnt/POOL/tempo/cle -o IdentitiesOnly=yes" clone -b nas git@github.com:COMPTE/tempo.git code
   git -C code config core.sshCommand "ssh -i /mnt/POOL/tempo/cle -o IdentitiesOnly=yes"
   ```

   À la première connexion, compare l'empreinte affichée avec celles publiées par GitHub avant de répondre `yes`.

4. Crée la clé des menus et garde-la dans ton gestionnaire de mots de passe.

   ```bash
   openssl rand -hex 32
   ```

5. Dans TrueNAS : Apps > Discover Apps > ⋮ > Install via YAML, nom `tempo`. Colle `deploy/truenas.yaml` et remplace les repères.

6. Dans nginx, envoie l'adresse de Tempo vers `http://IP_LOCALE_DU_NAS:30095`, en HTTPS. `/api/health` doit répondre `{"ok":true}`.

## Mettre à jour

```bash
git -C /mnt/POOL/tempo/code pull
```

Redémarre ensuite l'app `tempo` dans TrueNAS : le nouveau code n'est lu qu'au démarrage.
