/**
 * Règles pures du cycle de vie d'un match. Les Server Actions les appliquent
 * avant leurs écritures et PostgreSQL les réapplique dans les RPC/triggers :
 * un contrôle client ou une lecture antérieure ne constitue jamais l'autorisation.
 */

export type StatutMatch =
  | "en_attente"
  | "contre_proposition"
  | "litige"
  | "valide"
  | "valide_auto"
  | "annule";

export type EtatMatchLifecycle = {
  joueur1_id: string;
  joueur2_id: string;
  statut: StatutMatch;
  score_propose: string | null;
  propose_par_id: string | null;
  tournament_id?: string | null;
  organisateur_id?: string | null;
};

export type ActionMatch =
  | "proposition_initiale"
  | "contre_proposition"
  | "validation"
  | "litige"
  | "saisie_organisateur";

export function estStatutTerminal(statut: StatutMatch): boolean {
  return statut === "valide" || statut === "valide_auto" || statut === "annule";
}

export function estParticipant(match: EtatMatchLifecycle, acteurId: string): boolean {
  return acteurId === match.joueur1_id || acteurId === match.joueur2_id;
}

function raisonCommune(match: EtatMatchLifecycle, action: ActionMatch): string | null {
  if (estStatutTerminal(match.statut)) {
    return "Ce match est déjà clôturé : aucun score ni statut ne peut être modifié.";
  }
  if (match.statut === "litige") {
    return "Ce match est en litige : il est exclu du calcul ELO.";
  }
  const scoreExistantRequis =
    action === "validation" || action === "contre_proposition" || action === "litige";
  if (scoreExistantRequis && !match.score_propose) {
    return "Aucun score n'a encore été proposé pour ce match.";
  }
  if (scoreExistantRequis && !match.propose_par_id) {
    return "L'auteur du score n'est pas identifié.";
  }
  return null;
}

/** Raison pour laquelle un acteur ne peut pas effectuer l'action, ou null. */
export function raisonActionMatch(
  match: EtatMatchLifecycle,
  action: ActionMatch,
  acteurId: string
): string | null {
  const commune = raisonCommune(match, action);
  if (commune) return commune;

  if (action === "saisie_organisateur") {
    if (!match.tournament_id || !match.organisateur_id) {
      return "Ce match n'appartient à aucun tournoi.";
    }
    if (acteurId !== match.organisateur_id) return "Non autorisé";
    return match.statut === "en_attente" || match.statut === "contre_proposition"
      ? null
      : "Ce match ne peut plus recevoir de score.";
  }

  if (!estParticipant(match, acteurId)) return "Non autorisé";

  if (action === "proposition_initiale") {
    if (match.statut !== "en_attente" || match.score_propose !== null) {
      return "Un score a déjà été proposé : utilisez la validation ou la contre-proposition.";
    }
    return null;
  }

  // Validation, contre-proposition et litige sont réservés à l'adversaire du
  // dernier proposant. Jamais d'auto-validation d'un score que l'on a saisi.
  if (match.propose_par_id === acteurId) {
    return "Vous ne pouvez pas valider, contre-proposer ou contester votre propre score.";
  }
  if (match.statut !== "en_attente" && match.statut !== "contre_proposition") {
    return "Ce match ne peut plus recevoir cette action.";
  }
  return null;
}
