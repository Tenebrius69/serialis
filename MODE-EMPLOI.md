# Mode d'emploi de Sérialis

Quatre étapes, environ un quart d'heure. Pas besoin d'être informaticien : il suffit de recopier quelques commandes.

Les réglages avancés (accès depuis Internet, sauvegarde, mise à jour) sont dans [INSTALLATION.md](INSTALLATION.md).

---

## 1. Installer

**Ce qu'il faut :**
- une machine allumée en permanence sur votre réseau (ordinateur, mini-PC, NAS…) avec **Docker** installé (« Docker Desktop » sous Windows et Mac) ;
- votre compte **Plex** (celui de votre serveur de vidéos).

Ouvrez un terminal sur cette machine et recopiez ces lignes, une par une :

```sh
git clone https://github.com/Tenebrius69/serialis serialis
cd serialis/deploiement
docker compose up -d
docker compose logs
```

La dernière commande affiche un **code d'installation** de la forme `XXXX-XXXX-XXXX-XXXX` : notez-le.

## 2. Saisir le code d'installation

Depuis un ordinateur ou un téléphone de la maison, ouvrez votre navigateur à l'adresse `http://adresse-ip-de-la-machine:3000` (par exemple `http://10.0.0.20:3000`).

Sur la page **Premier démarrage** :
1. recopiez le code dans **Code d'installation** ;
2. choisissez un **Mot de passe** (10 caractères au moins) et retapez-le dans **Confirmation** ;
3. cliquez sur **Créer le mot de passe**.

![Page Premier démarrage, code d'installation saisi (code d'essai)](captures/installation.png)

*Le code ci-dessus est un exemple : utilisez celui affiché par votre machine. Il change à chaque redémarrage.*

## 3. Connecter Plex et choisir ses bibliothèques

Ouvrez le menu (en haut à gauche), puis **Outils**. La **Mise en route** vous guide pas à pas :

1. **Se connecter à Plex** : cliquez sur **Se connecter avec Plex**, puis connectez-vous dans la fenêtre de Plex qui s'ouvre. Sérialis ne voit jamais votre mot de passe Plex. Si la fenêtre ne s'ouvre pas, dépliez **Autre méthode** (code à saisir sur plex.tv/link). Si vous avez plusieurs serveurs, Sérialis demande « Quel serveur suivre ? » : choisissez le vôtre.
2. **Choisir les séries** : cliquez sur **Ajouter depuis Plex**, sélectionnez une ou plusieurs bibliothèques, puis les séries à suivre.
3. Les étapes suivantes (**Identifier**, **Auditer**) sont facultatives au début : vous pourrez y revenir.

![Page Outils avant la connexion à Plex](captures/connexion-plex.png)

## 4. Découvrir Bibliothèque, Planning et Audit

| | |
|---|---|
| ![Bibliothèque](captures/bibliotheque.png) | **Bibliothèque** : toutes vos séries suivies, avec les épisodes manquants (déjà diffusés mais absents de votre serveur). |
| ![Planning](captures/planning.png) | **Planning** : les prochains épisodes de vos séries, jour par jour. |
| ![Audit](captures/audit.png) | **Audit** : langues audio, sous-titres et qualité de vos fichiers, série par série. |

*Captures prises sur une base de démonstration : séries et affiches fictives.*

---

**Un souci ?** Mot de passe oublié, accès par un nom plutôt qu'une adresse, sauvegarde : voir [INSTALLATION.md](INSTALLATION.md). Sur téléphone : [TELEPHONE.md](TELEPHONE.md).
