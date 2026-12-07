# Mentions, sources et licences

Sérialis est un logiciel libre sous licence [GNU AGPL-3.0](LICENSE), fourni **sans aucune garantie**. Chaque utilisateur répond des contenus de son propre serveur et du respect des conditions des services qu'il branche.

## Non-affiliation

Sérialis est un projet indépendant. Il n'est ni affilié, ni approuvé, ni soutenu par Plex Inc., TVMaze, AniList, BetaSeries, Google / YouTube ou JetBrains. Les noms cités sont les marques de leurs propriétaires et ne servent qu'à décrire la compatibilité.

## Plex

Sérialis se connecte au serveur Plex **de l'utilisateur**, avec son propre compte, par l'autorisation officielle de plex.tv (Sérialis ne voit jamais le mot de passe). Le nom de produit envoyé à Plex est « Serialis ». Ni le nom ni le logo de Sérialis n'utilisent la marque Plex. Règles de la marque : [Plex Trademarks and Guidelines](https://www.plex.tv/about/privacy-legal/plex-trademarks-and-guidelines/).

## Données de séries

| Source | Usage dans Sérialis | Conditions |
|---|---|---|
| [TVMaze](https://www.tvmaze.com) | Fiches, épisodes et dates de diffusion, lus à la demande | Données sous licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), attribution par lien vers tvmaze.com ; limites de débit de l'API respectées ([conditions](https://www.tvmaze.com/api)) |
| [AniList](https://anilist.co) | Dates de diffusion des animes, lues à la demande | [Conditions de l'API](https://docs.anilist.co/guide/terms-of-use) : usage gratuit non commercial, limites de débit, pas de stockage massif |
| [BetaSeries](https://www.betaseries.com) | Fiches et épisodes, en option | **Aucune clé fournie** : chacun saisit sa propre clé et accepte les [conditions de BetaSeries](https://developers.betaseries.com/docs/getting-started/terms) |
| [Fribb / anime-lists](https://github.com/Fribb/anime-lists) | Correspondance des identifiants d'animes (TVDB, TMDB, AniList…) | Fichier **téléchargé à l'usage** depuis GitHub, jamais redistribué dans ce dépôt ; il est construit à partir des projets [anime-offline-database](https://github.com/manami-project/anime-offline-database) et [Anime-Lists](https://github.com/Anime-Lists/anime-lists), dont les conditions s'appliquent |

Aucune donnée de ces services n'est incluse dans le dépôt : tout est lu à la demande, depuis l'installation de chaque utilisateur.

## Bandes-annonces YouTube

Les bandes-annonces sont lues dans le lecteur intégré officiel de YouTube, en mode « sans cookies » (`youtube-nocookie.com`), avec les miniatures de `ytimg.com`. Aucune vidéo n'est téléchargée ni modifiée. Conditions : [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service).

## Police

[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), © JetBrains, sous licence SIL Open Font License 1.1, intégrée par le paquet `@fontsource/jetbrains-mono` (le texte de la licence accompagne le paquet).

## Dépendances

Les bibliothèques utilisées (voir `app/package.json`) restent sous leurs licences respectives.

## Logo et icônes

Logo et icônes de Sérialis : créations originales du projet, sous la même licence que le code.
