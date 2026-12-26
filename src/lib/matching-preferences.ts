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
 * obligatoire, cf. AGENTS.md, mais on ne laisse jamais passer un défi sur la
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
 * Un tournoi "masculin"/"feminin" n'accepte que les joueurs du sexe
 * correspondant. Un joueur qui a choisi "uniquement non-mixtes" ne peut pas
 * rejoindre un tournoi déclaré mixte ; dans un tournoi d'un seul sexe, sa
 * préférence est respectée lorsque son genre correspond à la catégorie.
 */
export function verifierCompatibiliteTournoi(
  mixiteTournoi: MixiteTournoi,
  sexeJoueur: Sexe | null,
  preferenceMixite: PreferenceMixite = "peu_importe"
): string | null {
  if (mixiteTournoi === "mixte") {
    return preferenceMixite === "non_mixte"
      ? "Ce tournoi est mixte : il ne correspond pas à votre préférence de rencontres non-mixtes."
      : null;
  }

  const attendu: Sexe = mixiteTournoi === "masculin" ? "M" : "F";
  if (sexeJoueur !== attendu) {
    return `Ce tournoi est réservé aux personnes de sexe ${mixiteTournoi === "masculin" ? "masculin" : "féminin"}.`;
  }
  return null;
}
