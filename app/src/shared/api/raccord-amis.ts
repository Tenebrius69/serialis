import type { SerieAmi, SectionAmi, AjoutAmi, BilanAmis, ServeurPartage, PlafondsLecture } from "./types";

/** Raccord « amis » côté API du navigateur, version sans serveurs partagés : mêmes signatures, toujours refusé. */
const absent = <T,>(): Promise<T> => Promise.reject(new Error("Fonction indisponible"));

export const apiAmis = {
  amis: () => absent<ServeurPartage[]>(),
  amiLecture: (_id: string, _autorisee: boolean) => absent<{ success: true; lecture: boolean }>(),
  plafondsLecture: () => absent<PlafondsLecture>(),
  plafondsLectureEnregistrer: (_p: PlafondsLecture) => absent<PlafondsLecture>(),
  amiAjouter: (_clientIdentifier: string) => absent<AjoutAmi>(),
  amiSections: (_clientIdentifier: string, _sections: string[]) => absent<{ success: true; sections: number }>(),
  amiBibliotheques: (_id: string) => absent<SectionAmi[]>(),
  amiSeries: (_id: string, _cle: string) => absent<{ series: SerieAmi[]; tronque: boolean }>(),
  amiChoisirSeries: (_id: string, _cle: string, _ajouter: string[], _retirer: string[]) => absent<{ success: true; ajoutees: number; retirees: number }>(),
  amiRetirer: (_clientIdentifier: string) => absent<{ success: true }>(),
  syncAmis: () => absent<BilanAmis>(),
};
