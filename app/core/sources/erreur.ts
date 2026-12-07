// Erreur d'une source externe (statut HTTP à renvoyer côté serveur PC ; message clair côté PWA).
export class ErreurSource extends Error {
  constructor(public status: number, message: string) { super(message); }
}
