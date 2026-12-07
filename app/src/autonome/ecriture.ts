// Écritures locales propres à l'appli autonome (suppression d'une série, réinitialisation) et réglages internes (magasin `settings`).
// Jamais de magasin `secrets` ici : le jeton Plex ne se supprime que par la déconnexion (coffre-jeton.ts).

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx: IDBTransaction) => new Promise<void>((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error ?? new Error("Transaction annulée")); });

export async function lireReglage<T>(db: IDBDatabase, cle: string): Promise<T | undefined> {
  return (await req(db.transaction("settings").objectStore("settings").get(cle)))?.value as T | undefined;
}
export async function ecrireReglage(db: IDBDatabase, cle: string, valeur: unknown): Promise<void> {
  const tx = db.transaction("settings", "readwrite"), f = fin(tx);
  tx.objectStore("settings").put({ key: cle, value: valeur });
  await f;
}

const LIES = ["external_ids", "series_categories", "seasons", "link_confirmations"] as const;

/** Supprime une série (clé Plex) et tout ce qui s'y rattache. Sans effet si elle n'existe pas. */
export async function supprimerSerie(db: IDBDatabase, ratingKey: string): Promise<void> {
  const tx = db.transaction(["series", "episodes", "episode_files", "file_streams", ...LIES], "readwrite"), f = fin(tx);
  f.catch(() => {});
  const serie = (await req(tx.objectStore("series").index("rating_key").getAll(ratingKey)))[0];
  if (serie) {
    const id: number = serie.id;
    for (const e of await req(tx.objectStore("episodes").index("series_id").getAll(id))) {
      for (const fi of await req(tx.objectStore("episode_files").index("episode_id").getAll(e.id))) {
        for (const x of await req(tx.objectStore("file_streams").index("file_id").getAllKeys(fi.id))) await req(tx.objectStore("file_streams").delete(x));
        await req(tx.objectStore("episode_files").delete(fi.id));
      }
      await req(tx.objectStore("episodes").delete(e.id));
    }
    for (const m of ["external_ids", "series_categories", "seasons"] as const) {
      for (const k of await req(tx.objectStore(m).index("series_id").getAllKeys(id))) await req(tx.objectStore(m).delete(k));
    }
    await req(tx.objectStore("link_confirmations").delete(id));
    await req(tx.objectStore("series").delete(id));
  }
  await f;
}

/** Vide le catalogue (séries, épisodes, fichiers, journaux). Les réglages et le jeton Plex sont conservés. */
export async function viderCatalogue(db: IDBDatabase): Promise<void> {
  const noms = ["series", "episodes", "episode_files", "file_streams", "sections", "sync_runs", "categories", ...LIES];
  const tx = db.transaction(noms, "readwrite"), f = fin(tx);
  f.catch(() => {});
  for (const n of noms) await req(tx.objectStore(n).clear());
  const reg = db.transaction("settings", "readwrite");
  reg.objectStore("settings").delete("sync_etat");
  await Promise.all([f, fin(reg)]);
}

/** « C'est la bonne série » : garde (ou retire, `signature` nulle) la confirmation de liaison d'une série. */
export async function confirmerLiaison(db: IDBDatabase, serieId: number, signature: string | null): Promise<void> {
  const tx = db.transaction("link_confirmations", "readwrite"), f = fin(tx);
  if (signature == null) tx.objectStore("link_confirmations").delete(serieId);
  else tx.objectStore("link_confirmations").put({ series_id: serieId, signature, confirmed_at: new Date().toISOString() });
  await f;
}
