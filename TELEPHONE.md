# Version téléphone autonome

Une version de l'application tourne entièrement dans le navigateur du téléphone, sans serveur Sérialis : elle parle directement à Plex (plex.tv et les adresses `plex.direct` de votre serveur), à TVMaze et à AniList. Les données restent dans le téléphone (stockage du navigateur) ; aucun jeton ni aucune donnée ne passe par le site qui la sert.

## Construire

Avec Node 22 :

```sh
cd app
npm ci
npm run build:autonome
```

Le dossier `app/dist-autonome/` contient le site statique complet (page, service worker, manifeste, icônes).

## Publier

Servez ce dossier comme un site statique **en HTTPS** (obligatoire : service worker, installation sur l'écran d'accueil, appels aux adresses `plex.direct`). N'importe quel hébergeur de fichiers statiques ou un conteneur nginx / Caddy convient, de préférence sur un nom à lui (par exemple `tel.example.com`), distinct du serveur Docker.

En-têtes conseillés :
- `Strict-Transport-Security` ;
- `Content-Security-Policy` stricte, avec `connect-src` limitée à `https://plex.tv`, `https://*.plex.direct:*`, `https://api.tvmaze.com`, `https://graphql.anilist.co` et `https://raw.githubusercontent.com` ;
- `Cache-Control: no-cache` pour `sw.js` et le manifeste.

La page porte déjà la même politique en `<meta http-equiv="Content-Security-Policy">`, en filet de sécurité ; l'en-tête HTTP reste conseillé (lui seul couvre `frame-ancestors`). Les jetons Plex sont gardés en clair dans le stockage du navigateur du téléphone : protégez l'appareil par un verrouillage.

Aucun fichier du dossier `server/` ni aucune base n'est à publier.

## Utiliser

Ouvrez l'adresse sur le téléphone, ajoutez-la à l'écran d'accueil, puis connectez votre compte Plex depuis l'accueil. « Se déconnecter de Plex » efface les jetons du téléphone.
