/**
 * Règles du message personnel joint à un défi — fonctions pures, sans aucun
 * import serveur, pour la même raison que optionsClassementFederal vit dans
 * format.ts et non dans federal-ranking.ts (cf. AGENTS.md) : les composants
 * client (formulaire de défi) doivent pouvoir importer la limite et la
 * normalisation sans tirer `next/headers` via src/lib/challenges.ts.
 * Testées unitairement comme score.ts / password.ts.
 */

/** Doit rester aligné avec la contrainte `char_length(message) <= 500` de la
 * table challenges (schema.sql + migration 021) : la base est le garde-fou,
 * cette constante n'est que la validation applicative qui rend l'erreur
 * lisible et borne la saisie côté formulaire. */
export const MESSAGE_DEFI_MAX = 500;

/**
 * Trim + vide -> null : un message composé uniquement d'espaces ne doit pas
 * produire un encadré vide dans l'email de notification ni sur les pages qui
 * affichent le défi. Lève si la limite est dépassée — la saisie est déjà
 * bornée côté client, donc n'arrive ici que via un client contourné.
 */
export function normaliserMessageDefi(message: string | null | undefined): string | null {
  const propre = (message ?? "").trim();
  if (propre === "") return null;
  if (propre.length > MESSAGE_DEFI_MAX) {
    throw new Error(`Le message personnel ne peut pas dépasser ${MESSAGE_DEFI_MAX} caractères.`);
  }
  return propre;
}
