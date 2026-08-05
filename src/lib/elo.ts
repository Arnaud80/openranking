/**
 * Openranking — Moteur de classement ELO
 *
 * Le calcul est volontairement simple et documenté publiquement (page
 * "Comment fonctionne le classement" côté front), conformément au PRD :
 * le K-factor et la formule doivent être transparents pour les joueurs.
 */

export interface EloResult {
  newRatingA: number;
  newRatingB: number;
  deltaA: number;
  deltaB: number;
}

/**
 * Probabilité de victoire attendue du joueur A face au joueur B,
 * selon la formule ELO standard (issue des échecs).
 */
export function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

/**
 * K-factor dégressif : plus élevé pour les nouveaux joueurs (montée rapide
 * vers leur vrai niveau), plus faible une fois établis.
 * Seuil et valeurs définis dans admin_settings côté back-office (valeurs
 * par défaut ci-dessous, affichées publiquement).
 */
export function kFactorFor(nbMatchsJoues: number): number {
  return nbMatchsJoues < 20 ? 32 : 16;
}

/**
 * Met à jour les ELO des deux joueurs après un match.
 * scoreA vaut 1 si A a gagné, 0 si A a perdu, 0.5 en cas de match nul
 * (rare au tennis, prévu par cohérence avec la formule générique).
 */
export function computeNewRatings(
  ratingA: number,
  ratingB: number,
  scoreA: 0 | 0.5 | 1,
  nbMatchsJouesA: number,
  nbMatchsJouesB: number
): EloResult {
  const expectedA = expectedScore(ratingA, ratingB);
  const expectedB = 1 - expectedA;
  const scoreB = 1 - scoreA;

  const kA = kFactorFor(nbMatchsJouesA);
  const kB = kFactorFor(nbMatchsJouesB);

  const deltaA = Math.round(kA * (scoreA - expectedA));
  const deltaB = Math.round(kB * (scoreB - expectedB));

  return {
    newRatingA: ratingA + deltaA,
    newRatingB: ratingB + deltaB,
    deltaA,
    deltaB,
  };
}

/**
 * ELO initial à partir du classement fédéral déclaré.
 * La table de correspondance vit en base (federal_ranking_elo_mapping)
 * pour rester ajustable sans redéploiement ; valeur de repli si le
 * classement n'est pas reconnu ou non déclaré (≈ "30/4" dans le barème).
 * À tenir synchronisée avec le défaut de handle_new_user() (schema.sql).
 */
export const ELO_INITIAL_PAR_DEFAUT = 1100;
