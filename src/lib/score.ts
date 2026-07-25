/**
 * Openranking — Validation du format de score de tennis.
 *
 * Fonction pure, sans dépendance serveur — partagée entre tous les écrans de
 * saisie de score (cf. src/components/score-entry-form.tsx), testée dans
 * score.test.ts sur le modèle d'elo.ts / elo.test.ts.
 */

/** Un set par groupe "jeux-jeux" (0-99, tolère un tie-break entre
 * parenthèses type "7-6(4)"), jusqu'à 5 sets séparés par un espace. */
const SCORE_REGEX = /^\d{1,2}-\d{1,2}(\(\d{1,2}\))?( \d{1,2}-\d{1,2}(\(\d{1,2}\))?){0,4}$/;

export const SCORE_FORMAT_HELP =
  "Un set par groupe, séparés par un espace : jeux du vainqueur puis jeux de l'adversaire pour chaque set. Exemple : 6-4 3-6 7-5. Score du tie-break entre parenthèses : 7-6(4).";

export function isScoreValide(score: string): boolean {
  return SCORE_REGEX.test(score.trim());
}
