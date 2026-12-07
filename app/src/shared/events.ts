/** Ouvre une page de l'application (hash) ; la clé éphémère sert à passer un contexte. */
export const goPage = (id: string) => { location.hash = id; };
export const FILTERS_EVENT = "psp:filters";
/** Flèches ← → dans le Planning : annulé (preventDefault) par la page quand la vue a une période à changer. */
export const PERIOD_EVENT = "psp:period";
/** Actions du bandeau des onglets (téléphone) : detail = "search" | "refresh" | "reset" | "today" ; chaque page écoute celles qu'elle gère. */
export const ACTION_EVENT = "psp:action";
export type TabAction = "search" | "refresh" | "reset" | "view" | "sort" | "today" | "connect" | "compare" | "streams" | "v-list" | "v-week" | "v-posters" | "v-month" | "v-timeline";
/** Les données locales ont changé (fin d'une synchronisation de la version autonome) : les lectures en cours se rechargent (useAsync). */
export const DONNEES_EVENT = "psp:donnees";
