/** Durée par défaut de conservation des tournois sans match joué.
 * Les campagnes joueur utilisent leur propre calendrier dans reminder-schedule.ts.
 * Le critère ci-dessous concerne les tournois vides ; le classement exige un match validé.
 */

export const DELAI_SANS_MATCH_MOIS_DEFAUT = 3;

/** Un match compte comme joué dès qu'un score a été saisi, ou que son statut
 * est celui d'un résultat (validé, contesté, contre-proposé). Un match
 * simplement planifié (`en_attente` sans score) ou annulé sans score n'a pas
 * été joué. Même critère que le `NOT EXISTS` de `lister_tournois_vides_expires`. */
export function matchCompteCommeJoue(statut: string, scorePropose: string | null): boolean {
  if (scorePropose != null) return true;
  return (
    statut === "valide" ||
    statut === "valide_auto" ||
    statut === "litige" ||
    statut === "contre_proposition"
  );
}

type ClientReglage = {
  from: (table: string) => {
    select: (colonnes: string) => {
      eq: (colonne: string, valeur: string) => {
        maybeSingle: () => PromiseLike<{ data: { valeur: unknown } | null }>;
      };
    };
  };
};

/** Lit `delai_sans_match_mois`. Un réglage absent ou illisible retombe sur
 * le défaut, pour que l’email de suppression de tournoi décrive la même durée que le filtre SQL. */
export async function lireDelaiSansMatchMois(supabase: ClientReglage): Promise<number> {
  const { data } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "delai_sans_match_mois")
    .maybeSingle();
  const mois = Number(data?.valeur);
  if (!Number.isInteger(mois) || mois < 0) return DELAI_SANS_MATCH_MOIS_DEFAUT;
  return mois;
}
