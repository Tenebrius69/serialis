# Installation (serveur Docker)

Il faut une machine du réseau local avec Docker et Docker Compose, et un compte Plex.

## 1. Démarrer

```sh
git clone https://github.com/Tenebrius69/serialis serialis
cd serialis/deploiement
docker compose up -d
docker compose logs
```

Les journaux affichent un **code d'installation** (`XXXX-XXXX-XXXX-XXXX`). Aucune variable n'est obligatoire : le fichier `env.exemple` décrit les réglages facultatifs (copiez-le en `.env`).

## 2. Créer le mot de passe

Ouvrez `http://adresse-ip-de-la-machine:3000` (par exemple `http://10.0.0.20:3000`) depuis un ordinateur ou un téléphone du réseau local. Saisissez le code d'installation, puis choisissez un mot de passe (10 caractères au moins).

- Tant qu'aucun mot de passe n'existe, l'application ne montre aucune donnée : seule la page d'installation répond.
- Le code change à chaque redémarrage ; après 5 erreurs, l'adresse est bloquée 15 minutes.
- Mot de passe oublié : `docker compose exec serialis npx tsx scripts/set-password.ts` (toutes les sessions sont fermées).
- Accès par un nom (ex. `serialis.test`) plutôt que par l'adresse IP : ajoutez ce nom à `ALLOWED_HOSTS` dans `.env`.
- En `http://` sur le réseau local, le mot de passe et le cookie de session circulent **en clair** (un bandeau le rappelle sur la page de connexion) : réservez cet usage à un réseau de confiance (pas un Wi-Fi partagé) ; sinon, passez par un proxy HTTPS (section 4).

## 3. Connecter Plex

Onglet des outils : connectez votre compte Plex, puis choisissez votre serveur. L'identifiant client Plex est propre à votre installation et gardé dans la base.

## 4. Accès depuis Internet

Uniquement derrière un proxy HTTPS (exemple Caddy en commentaire dans `deploiement/compose.yaml`), avec `TRUST_PROXY=1` et `COOKIE_SECURE=1`, et après avoir créé le mot de passe. N'ouvrez jamais le port 3000 directement sur Internet.

> **Attention : Docker passe outre le pare-feu de la machine.** Un port publié par Docker (`3000:3000` par défaut) est ouvert sur toutes les interfaces, même si ufw ou firewalld le bloquent. Sur un serveur loué (VPS) ou toute machine exposée à Internet, mettez `PORT_HOTE=127.0.0.1:3000` dans `.env` (ou retirez le port, comme dans l'exemple Caddy) et passez par le proxy HTTPS ; sinon Sérialis est joignable depuis Internet en HTTP clair.

**Hors Docker** (`npx tsx server.ts`), l'application n'écoute que sur la machine elle-même et n'exige alors **aucun mot de passe** tant qu'il n'est pas créé : c'est un usage personnel, sur cette machine seule. Ne la placez pas derrière un proxy dans ce mode ; pour un accès par le réseau, utilisez Docker.

## 5. Sauvegarder

Tout tient dans le volume Docker `serialis-donnees` :
- `serialis.db` : la base (séries, réglages, mot de passe haché) ;
- `serialis.cle` : la clé qui chiffre les jetons Plex. **Sans elle, la base restaurée devra être reconnectée à Plex.** Gardez-la avec la base, jamais dans un dépôt Git.

Sauvegarde à froid (application arrêtée quelques secondes) :

```sh
docker compose stop
docker run --rm -v deploiement_serialis-donnees:/data:ro -v "$PWD":/sauvegarde alpine \
  tar czf /sauvegarde/serialis-$(date +%F).tar.gz -C /data .
docker compose start
```

Le nom du volume est préfixé par celui du dossier (`deploiement_` ici) : `docker volume ls` le confirme. Restauration : même commande avec `tar xzf` vers le volume, application arrêtée.

## 6. Mettre à jour

```sh
git pull
docker compose up -d --build
```

La base est migrée au démarrage, sans perte ; faites une sauvegarde avant.
