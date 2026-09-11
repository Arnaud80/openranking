/**
 * Règles du petit message personnel joint à la saisie d'un score — mêmes
 * contraintes de forme que le message de défi (challenge-message.ts), fichier
 * séparé et volontairement sans import serveur pour la même raison :
 * ScoreEntryForm (composant client) doit pouvoir importer la limite sans
 * tirer `next/headers` via matches.ts. Testées unitairement comme score.ts.
 */

/** Doit rester aligné avec la contrainte `char_length(message_score) <= 300`
 * de la table matches (schema.sql + migration 023) — plus court que les 500
 * caractères du message de défi, "petit message" côté produit. */
export const MESSAGE_SCORE_MAX = 300;

/**
 * Trim + vide -> null : un message composé uniquement d'espaces ne doit pas
 * produire un encadré vide dans l'email de notification ni sur "Score à
 * valider". Lève si la limite est dépassée — la saisie est déjà bornée côté
 * client, donc n'arrive ici que via un client contourné.
 */
export function normaliserMessageScore(message: string | null | undefined): string | null {
  const propre = (message ?? "").trim();
  if (propre === "") return null;
  if (propre.length > MESSAGE_SCORE_MAX) {
    throw new Error(`Le message ne peut pas dépasser ${MESSAGE_SCORE_MAX} caractères.`);
  }
  return propre;
}
