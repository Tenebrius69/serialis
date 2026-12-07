// Coffre du jeton Plex (PWA autonome). Le jeton du SERVEUR est chiffré en AES-GCM (IV aléatoire par chiffrement)
// avec une clé WebCrypto NON EXTRACTIBLE gardée dans le magasin `secrets` d'IndexedDB (jamais exporté, jamais dans le JSON).
// Le jeton n'est jamais journalisé ni placé dans une adresse. `oublier` efface la clé et le jeton.
// Limite assumée : un script injecté pourrait demander le déchiffrement tant que la page est ouverte (CSP stricte requise).

const CLE = "cle-aes", JETON = "jeton-serveur";
export interface InfoServeur { machineId: string; url: string; nom: string }
interface LigneJeton extends InfoServeur { key: string; iv: Uint8Array; donnees: ArrayBuffer }

const demande = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fini = (tx: IDBTransaction) => new Promise<void>((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });
const lire = <T>(db: IDBDatabase, key: string) => demande<T | undefined>(db.transaction("secrets").objectStore("secrets").get(key));

async function cleAes(db: IDBDatabase, creer: boolean): Promise<CryptoKey | null> {
  const l = await lire<{ key: string; cle: CryptoKey }>(db, CLE);
  if (l?.cle) return l.cle;
  if (!creer) return null;
  const cle = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const tx = db.transaction("secrets", "readwrite");
  tx.objectStore("secrets").put({ key: CLE, cle });
  await fini(tx);
  return cle;
}

/** Chiffre et garde le jeton du serveur (remplace le précédent). */
export async function garderJeton(db: IDBDatabase, jeton: string, info: InfoServeur): Promise<void> {
  const cle = await cleAes(db, true) as CryptoKey;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const donnees = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, new TextEncoder().encode(jeton));
  const tx = db.transaction("secrets", "readwrite");
  tx.objectStore("secrets").put({ key: JETON, iv, donnees, ...info } satisfies LigneJeton);
  await fini(tx);
}

/** Jeton du serveur en clair (en mémoire seulement), ou null s'il n'y en a pas ou s'il est illisible. */
export async function lireJeton(db: IDBDatabase): Promise<{ jeton: string } & InfoServeur | null> {
  const l = await lire<LigneJeton>(db, JETON), cle = await cleAes(db, false);
  if (!l || !cle) return null;
  try {
    const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: l.iv as BufferSource }, cle, l.donnees);
    return { jeton: new TextDecoder().decode(clair), machineId: l.machineId, url: l.url, nom: l.nom };
  } catch { return null; }
}

/** Serveur connu, sans toucher au jeton (pour l'affichage). */
export async function serveurConnecte(db: IDBDatabase): Promise<InfoServeur | null> {
  const l = await lire<LigneJeton>(db, JETON);
  return l ? { machineId: l.machineId, url: l.url, nom: l.nom } : null;
}

/** Se déconnecter : efface la clé et le jeton. */
export async function oublier(db: IDBDatabase): Promise<void> {
  const tx = db.transaction("secrets", "readwrite");
  tx.objectStore("secrets").clear();
  await fini(tx);
}
