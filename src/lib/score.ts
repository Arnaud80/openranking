/**
 * Openranking — Validation du format de score de tennis.
 *
 * Fonction pure, sans dépendance serveur — partagée entre tous les écrans de
 * saisie de score (cf. src/components/score-entry-form.tsx), testée dans
 * score.test.ts sur le modèle d'elo.ts / elo.test.ts.
 *
 * Format unique : match en 2 sets gagnants (best of 3, pas de super tie-break).
 * Convention déjà en place ailleurs dans le code (vainqueur_id = propose_par_id) :
 * le premier nombre de chaque set est toujours le nombre de jeux du VAINQUEUR du
 * match (même s'il a perdu ce set), le second celui de l'adversaire. Le
 * vainqueur doit donc apparaître en tête sur exactement 2 des 2 ou 3 sets
 * joués, et un 3e set n'est valide que si les deux premiers sont partagés
 * (sinon le match se serait arrêté après 2 sets).
 */

const SET_REGEX = /^(\d{1,2})-(\d{1,2})(?:\((\d{1,2})\))?$/;

export const SCORE_FORMAT_HELP =
  "Match en 2 sets gagnants. Un set par groupe, séparés par un espace : jeux du vainqueur puis de l'adversaire pour chaque set, ex. 6-4 3-6 7-5. Sets valides : 6-0 à 6-4, 7-5, ou 7-6 avec le score du tie-break entre parenthèses (ex. 7-6(4)).";

/** Un set de tennis valide : victoire à 6 jeux avec 2 jeux d'écart minimum
 * (6-0 à 6-4), à 7-5, ou à 7-6 avec tie-break obligatoirement précisé entre
 * parenthèses. Aucune autre combinaison (6-5, 6-6, 8-6...) n'existe en
 * tennis. */
function setEstValide(jeuxGagnant: number, jeuxPerdant: number, tieBreak: number | null): boolean {
  if (jeuxGagnant === 6 && jeuxPerdant <= 4) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 5) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 6) return tieBreak !== null && tieBreak >= 0 && tieBreak <= 20;
  return false;
}

export function isScoreValide(score: string): boolean {
  const sets = score.trim().split(/\s+/).filter(Boolean);
  if (sets.length < 2 || sets.length > 3) return false;

  const parsedSets: { a: number; b: number }[] = [];
  for (const set of sets) {
    const match = SET_REGEX.exec(set);
    if (!match) return false;
    const a = Number(match[1]);
    const b = Number(match[2]);
    const tieBreak = match[3] !== undefined ? Number(match[3]) : null;
    if (!setEstValide(Math.max(a, b), Math.min(a, b), tieBreak)) return false;
    parsedSets.push({ a, b });
  }

  const setsGagnesParA = parsedSets.filter((s) => s.a > s.b).length;
  if (setsGagnesParA !== 2) return false;

  if (parsedSets.length === 3) {
    const deuxPremiersGagnesParA = parsedSets.slice(0, 2).filter((s) => s.a > s.b).length;
    if (deuxPremiersGagnesParA === 2) return false; // le match se serait arrêté après 2 sets
  }

  return true;
}
