<p align="center"><img src="app/public/logo.svg" alt="" width="96" height="96"></p>

<h1 align="center">Sérialis</h1>

<p align="center"><a href="#français">Français</a> · <a href="#english">English</a></p>

> **Première fois ? Suivez le [mode d'emploi illustré](MODE-EMPLOI.md)** : installer, saisir le code, connecter Plex, découvrir l'application.
> *First time? Read the [illustrated guide](MODE-EMPLOI.md) (in French).*

---

## Français

**Sérialis : le calendrier de vos séries, relié à votre serveur Plex.** Prochaines sorties, épisodes manquants, audit des langues et de la qualité. À installer chez vous avec Docker. Non affilié à Plex.

| Bibliothèque | Planning | Audit |
|---|---|---|
| ![Bibliothèque](captures/bibliotheque.png) | ![Planning](captures/planning.png) | ![Audit](captures/audit.png) |

*Captures prises sur la base de démonstration : séries et affiches fictives.*

### Ce que fait Sérialis

- **Planning** : les prochains épisodes de vos séries, jour par jour, à partir de TVMaze, AniList ou BetaSeries.
- **Bibliothèque** : vos séries Plex, avec les épisodes manquants (diffusés mais absents de votre serveur).
- **Audit** : langues audio, sous-titres, résolution et codecs, série par série, pour repérer ce qui ne vous convient pas.
- **Lecteur intégré** : lecture d'un épisode de votre serveur Plex, relayée par Sérialis.
- **Téléphone** : interface adaptée, installable sur l'écran d'accueil ; une version autonome sans serveur existe aussi.

### Démarrer en 4 étapes

| 1. Installer | 2. Saisir le code | 3. Connecter Plex | 4. Utiliser |
|---|---|---|---|
| Docker et quatre commandes (ci-dessous) | ![Code d'installation](captures/installation.png) | ![Connexion à Plex](captures/connexion-plex.png) | ![Planning](captures/planning.png) |
| La machine affiche un code d'installation. | Page **Premier démarrage** : code, puis mot de passe. | Menu **Outils** : **Se connecter avec Plex**, puis vos bibliothèques. | **Bibliothèque**, **Planning**, **Audit**. |

Pas à pas, avec les écrans : [MODE-EMPLOI.md](MODE-EMPLOI.md).

### Installation

Il faut Docker et un compte Plex. En bref :

```sh
git clone https://github.com/Tenebrius69/serialis serialis
cd serialis/deploiement
docker compose up -d
docker compose logs   # affiche le code d'installation
```

Ouvrez ensuite `http://adresse-ip-de-la-machine:3000`, saisissez le code d'installation, créez le mot de passe, puis connectez votre compte Plex. Détails, sauvegarde et mise à jour : [INSTALLATION.md](INSTALLATION.md). Version téléphone autonome : [TELEPHONE.md](TELEPHONE.md).

**Sécurité** : Sérialis est fait pour le réseau local. Pour un accès depuis Internet, passez uniquement par un proxy HTTPS (voir INSTALLATION.md) ; n'ouvrez jamais le port 3000 directement. **Docker passe outre le pare-feu de la machine** (ufw, firewalld) : sur un serveur loué, mettez `PORT_HOTE=127.0.0.1:3000` dans `.env` et passez par le proxy HTTPS. En HTTP sur le réseau local, le mot de passe circule en clair : réservez-le à un réseau de confiance.

### Mentions

Sérialis est un projet indépendant, **non affilié à Plex Inc.**, ni à TVMaze, AniList, BetaSeries ou YouTube. Données de séries : [TVMaze](https://www.tvmaze.com) (CC BY-SA 4.0), [AniList](https://anilist.co), [BetaSeries](https://www.betaseries.com) (clé personnelle à saisir). Détail des sources, des conditions et des licences : [MENTIONS.md](MENTIONS.md).

### Licence

[GNU AGPL-3.0](LICENSE). Logiciel fourni sans aucune garantie ; chacun répond des contenus de son serveur.

Interface en français. Historique des versions : [CHANGELOG.md](CHANGELOG.md).

---

## English

**Sérialis: a TV show calendar for your own Plex server.** Upcoming releases, missing episodes, audio, subtitle and quality audit. Self-hosted with Docker. French UI. Not affiliated with Plex.

### Features

- **Schedule** (Planning): upcoming episodes of your shows, day by day, from TVMaze, AniList or BetaSeries.
- **Library** (Bibliothèque): your Plex shows, with missing episodes (aired but not on your server).
- **Audit**: audio languages, subtitles, resolution and codecs, show by show.
- **Built-in player**: play an episode from your Plex server, relayed by Sérialis.
- **Mobile**: responsive, installable on the home screen; a serverless standalone version is also available.

### Getting started

Four steps, with screenshots, in the [illustrated guide](MODE-EMPLOI.md) (French): install with Docker, enter the setup code shown by `docker compose logs`, connect Plex from the **Outils** (Tools) menu and pick your libraries, then explore **Bibliothèque** (Library), **Planning** (Schedule) and **Audit**.

### Installation

You need Docker and a Plex account:

```sh
git clone <repository-url> serialis
cd serialis/deploiement
docker compose up -d
docker compose logs   # shows the setup code
```

Then open `http://machine-ip-address:3000`, enter the setup code, create the password and connect your Plex account. Full guide (in French): [INSTALLATION.md](INSTALLATION.md).

**Security**: Sérialis is meant for your local network. For Internet access, only use an HTTPS reverse proxy; never expose port 3000 directly. **Docker bypasses the host firewall** (ufw, firewalld): on a rented server (VPS), set `PORT_HOTE=127.0.0.1:3000` in `.env` and go through the HTTPS proxy. Over plain HTTP on the local network, the password travels unencrypted: only use it on a trusted network.

### Credits

Sérialis is an independent project, **not affiliated with Plex Inc.**, nor with TVMaze, AniList, BetaSeries or YouTube. Show data from [TVMaze](https://www.tvmaze.com) (CC BY-SA 4.0), [AniList](https://anilist.co) and [BetaSeries](https://www.betaseries.com) (bring your own key). Sources, terms and licences: [MENTIONS.md](MENTIONS.md).

### License

[GNU AGPL-3.0](LICENSE). Provided without any warranty; you are responsible for the content of your own server.
