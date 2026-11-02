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

export type PointHistoriqueElo = {
  elo: number;
  /** Cote juste avant le match qui a produit ce point. */
  eloAvant?: number | null;
};

/** Autant de matchs que le plafond de `derniers_points_elo`. */
export const LIMITE_COURBE_ELO = 24;

/**
 * Sommets de la courbe d'accueil, du plus ancien au plus récent.
 * L'entrée est déjà la fenêtre des derniers matchs (un point = un match
 * validé). La cote d'avant le plus ancien est le premier sommet : l'ELO
 * initial tant que la carrière tient dans la fenêtre. Sans elle, seulement
 * les cotes d'après.
 */
export function serieCourbeElo(points: PointHistoriqueElo[]): number[] {
  if (points.length === 0) return [];
  const apres = points.map((point) => point.elo);
  const depart = points[0].eloAvant;
  return depart == null ? apres : [depart, ...apres];
}

/**
 * Plus haute cote connue : la cote actuelle, ou un sommet d'historique
 * (après un match, ou juste avant).
 */
export function meilleurEloConnu(actuel: number, plusHautApres: number | null, plusHautAvant: number | null): number {
  return Math.max(actuel, plusHautApres ?? Number.NEGATIVE_INFINITY, plusHautAvant ?? Number.NEGATIVE_INFINITY);
}

/**
 * Écart du dernier match validé. `eloAvant` du dernier point est la source
 * (présent dès le premier match une fois la colonne renseignée). Sans elle,
 * on retombe sur la différence des deux derniers points.
 */
export function deltaDepuisHistorique(points: PointHistoriqueElo[]): number | null {
  const dernier = points[points.length - 1];
  if (!dernier) return null;
  if (dernier.eloAvant != null) return dernier.elo - dernier.eloAvant;
  const precedent = points[points.length - 2];
  if (!precedent) return null;
  return dernier.elo - precedent.elo;
}

/**
 * Garde les derniers points de chaque profil. L'entrée doit être
 * chronologique (plus ancien d'abord) : le delta et la courbe lisent
 * la fin de la série.
 */
export function derniersPointsParProfil<T extends { sportProfileId: string }>(points: T[], limite: number): T[] {
  const borne = Math.min(24, Math.max(1, Math.floor(limite)));
  const parProfil = new Map<string, T[]>();
  for (const point of points) {
    const liste = parProfil.get(point.sportProfileId);
    if (liste) liste.push(point);
    else parProfil.set(point.sportProfileId, [point]);
  }
  const resultat: T[] = [];
  for (const liste of parProfil.values()) {
    const debut = Math.max(0, liste.length - borne);
    for (let i = debut; i < liste.length; i++) resultat.push(liste[i]);
  }
  return resultat;
}
