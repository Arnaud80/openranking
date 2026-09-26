/**
 * Un défi déjà accepté peut être annulé par l'un ou l'autre joueur tant que
 * le match qui en est né n'a pas encore de score. Module pur (aucun import
 * serveur) pour que le garde-fou soit testable sans tirer `next/headers`,
 * même séparation que `challenge-message.ts`.
 */
export type MatchDefiAccepte = {
  joueur1_id: string;
  joueur2_id: string;
  challenge_id: string | null;
  tournament_id: string | null;
  statut: string;
  score_propose: string | null;
};

/** null si l'annulation est permise ; sinon le message affiché au joueur. */
export function raisonRefusAnnulationDefiAccepte(match: MatchDefiAccepte, userId: string): string | null {
  if (userId !== match.joueur1_id && userId !== match.joueur2_id) {
    return "Non autorisé.";
  }
  if (!match.challenge_id || match.tournament_id) {
    return "Seuls les matchs issus d'un défi accepté peuvent être annulés ainsi.";
  }
  if (match.statut !== "en_attente" || match.score_propose) {
    return "Ce défi ne peut plus être annulé : un score a déjà été saisi, ou le match est déjà terminé.";
  }
  return null;
}
