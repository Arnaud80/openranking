/**
 * UX de création de club dans les parcours de lieu (issue #292).
 * Fonctions pures, sans import serveur : utilisables par les composants client.
 *
 * Règle retenue (A) : l'action de création n'apparaît en bouton primaire que
 * lorsque la recherche ne retourne aucun résultat ; sinon un lien discret
 * « Mon club n'est pas dans la liste… » reste disponible.
 */

export type EtatRechercheClub = {
  requete: string;
  ok: boolean;
  nombre: number;
} | null;

/** Vrai quand la recherche courante, resolue, ne retourne aucun club. */
export function aucunClubTrouve(etat: EtatRechercheClub, requete: string): boolean {
  const q = requete.trim();
  if (q.length < 2 || !etat || !etat.ok) return false;
  return etat.requete === q && etat.nombre === 0;
}

/** Message affiché à la place du générique « Aucun résultat pour cette recherche. » */
export function messageAucunClub(requete: string): string {
  return `Aucun club trouvé pour « ${requete.trim()} ».`;
}

/** Libellé du bouton primaire contextuel (ouvre le formulaire pré-rempli). */
export function libelleCreationFiche(requete: string): string {
  return `Créer la fiche « ${requete.trim()} »…`;
}

/** Lien discret proposé quand la recherche retourne des résultats (ou est vide). */
export const LIEN_CLUB_ABSENT = "Mon club n'est pas dans la liste…";

/** Libellé du bouton qui valide le choix dans le formulaire de création (issue #295). */
export const LIBELLE_VALIDATION_CLUB = "Valider ce club";

/** Champs obligatoires manquants dans le formulaire de création (issue #295). */
export function champsManquantsClub(
  nom: string,
  ville: { code: string } | null,
): { nom: boolean; ville: boolean } {
  return { nom: nom.trim() === "", ville: !ville || !ville.code };
}

/** Club déjà enregistré, pour pré-remplir le formulaire à la réouverture (issue #295). */
export type SelectionInitialeClub = {
  nom: string;
  commune: string;
  codeCommune: string;
  codePostal: string | null;
};

/**
 * Ligne d'attente honnête dans un résumé : la fiche publique n'existe pas
 * encore à cet instant (créée à la validation du formulaire, au callback
 * d'inscription ou à la création du tournoi selon la surface). « Associée »
 * couvre aussi le cas où une fiche du même nom existe déjà dans la commune
 * (assurer_club_joueur rattache l'existante au lieu d'en créer une).
 * `quand` commence par « à » : « à la validation de votre inscription »…
 */
export function phraseFichePubliqueAVenir(quand: string): string {
  return `Une fiche club publique de l’annuaire Openranking sera associée à ce club ${quand}. Vous pourrez la compléter depuis sa fiche.`;
}
