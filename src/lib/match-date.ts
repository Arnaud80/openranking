/**
 * Validation de la date réelle de la rencontre ("date_jouee") saisie avec le
 * score — fonction pure, même raison de fichier séparé que score-message.ts :
 * ScoreEntryForm (composant client) doit pouvoir la valider sans tirer de
 * dépendance serveur. Testée unitairement comme score.ts.
 */

/**
 * Comparaison lexicographique valide pour deux dates au format ISO
 * `AAAA-MM-JJ` (celui de `<input type="date">`). Le "aujourd'hui" ci-dessous
 * est calculé en UTC (`toISOString()`), alors que le champ par défaut côté
 * client (ScoreEntryForm) utilise l'heure locale du joueur : un joueur situé
 * dans un fuseau en avance sur UTC (ex. la France) peut donc légitimement
 * saisir une date locale "aujourd'hui" alors que l'horloge serveur, elle,
 * est encore hier en UTC — cette fonction tourne aussi bien côté client que
 * côté serveur (matches.ts), qui n'a aucune notion du fuseau du joueur. Une
 * tolérance d'un jour absorbe ce décalage sans avoir à faire remonter un
 * fuseau horaire jusqu'ici ; au-delà, la date est trop clairement future
 * pour être une simple histoire de fuseau.
 */
export function dateJoueeErreur(date: string | null | undefined): string | null {
  const valeur = (date ?? "").trim();
  if (valeur === "") {
    return "La date du match est obligatoire.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    return "Date invalide.";
  }
  const demainUtc = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  if (valeur > demainUtc) {
    return "La date du match ne peut pas être dans le futur.";
  }
  return null;
}
