export type Sexe = "F" | "M";
export type PreferenceMixite = "peu_importe" | "non_mixte";
export type MixiteTournoi = "mixte" | "masculin" | "feminin";

export type JoueurCompatibilite = {
  sexe: Sexe | null;
  preferenceMixite: PreferenceMixite;
};

/**
 * Deux joueurs sont compatibles pour un défi sauf si l'un des deux s'est
 * limité aux rencontres non-mixtes ("non_mixte") et qu'ils ne sont pas du
 * même sexe. Un sexe non déclaré (sexe null) est traité comme incompatible
 * dès qu'une préférence non-mixte est en jeu — le genre est censé être
 * obligatoire, cf. CLAUDE.md, mais on ne laisse jamais passer un défi sur la
 * base d'une donnée manquante.
 */
export function verifierCompatibiliteDefi(joueurA: JoueurCompatibilite, joueurB: JoueurCompatibilite): string | null {
  const exigeMemeSexe = joueurA.preferenceMixite === "non_mixte" || joueurB.preferenceMixite === "non_mixte";
  if (!exigeMemeSexe) return null;

  if (joueurA.sexe === null || joueurB.sexe === null || joueurA.sexe !== joueurB.sexe) {
    return "Défi impossible : l'un des deux joueurs a choisi de ne participer qu'à des rencontres non-mixtes.";
  }
  return null;
}

/**
 * Un tournoi "mixte" (valeur par défaut) accepte tout le monde. Un tournoi
 * "masculin"/"feminin" n'accepte que les joueurs du sexe correspondant —
 * la mixité du tournoi est fixée à sa création et ne dépend d'aucune
 * préférence individuelle, contrairement aux défis.
 */
export function verifierCompatibiliteTournoi(mixiteTournoi: MixiteTournoi, sexeJoueur: Sexe | null): string | null {
  if (mixiteTournoi === "mixte") return null;

  const attendu: Sexe = mixiteTournoi === "masculin" ? "M" : "F";
  if (sexeJoueur !== attendu) {
    return `Ce tournoi est réservé aux personnes de sexe ${mixiteTournoi === "masculin" ? "masculin" : "féminin"}.`;
  }
  return null;
}
