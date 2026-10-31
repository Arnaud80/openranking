/**
 * Choix de phase finale d'un tournoi en poules.
 *
 * La même règle est appliquée par le trigger `protege_phase_finale_tournoi`
 * (migration 042, `supabase/schema.sql`) : un écart ici laisserait l'interface
 * proposer un changement que la base refuse, ou l'inverse.
 */

const STATUTS_TERMINAUX = new Set(["valide", "valide_auto", "annule"]);

export type MatchPhaseFinale = {
  poolId: string | null;
  statut: string;
  round: number | null;
};

/**
 * L'organisateur peut encore changer `phase_finale`.
 * Faux dès qu'un match de tableau existe, ou que chaque poule a au moins un
 * match et que tous ces matchs sont terminés (validés ou annulés).
 * Sans poule, le choix reste ouvert.
 */
export function phaseFinaleModifiable(
  pools: { id: string }[],
  matchs: MatchPhaseFinale[]
): boolean {
  if (matchs.some((match) => match.round != null)) return false;
  if (pools.length === 0) return true;
  return pools.some((pool) => {
    const matchsPoule = matchs.filter((match) => match.poolId === pool.id);
    return matchsPoule.length === 0 || matchsPoule.some((match) => !STATUTS_TERMINAUX.has(match.statut));
  });
}

export function libelleChoixPhaseFinale(phaseFinale: boolean): string {
  return phaseFinale ? "Élimination directe" : "Classement des poules";
}

export function notePhaseFinale(phaseFinale: boolean): string {
  if (phaseFinale) {
    return "Après les poules, les 2 premiers de chaque poule jouent un tableau à élimination directe. Une poule de 3 joueurs ou moins n'envoie que son 1er. Ce choix reste modifiable tant que les poules ne sont pas terminées.";
  }
  return "Le tournoi s'arrête au classement de chaque poule. Ce choix reste modifiable tant que les poules ne sont pas terminées.";
}
