/**
 * Règle « sans match » (classement public et tournois vides).
 *
 * La même échéance, `admin_settings.delai_sans_match_mois` (défaut 3), est
 * appliquée en SQL par `get_classement_tennis`, `lister_joueurs_sortie_classement`
 * et `lister_tournois_vides_expires` (migrations 028 et 030). Pour le
 * classement, le délai court depuis la plus récente de l'inscription et de
 * la dernière demande de défi (envoyée ou reçue). Ce module ne recalcule
 * pas les mois : il porte le défaut affiché dans l'aide et le critère
 * « match joué », revérifié par le batch juste avant une suppression.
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
 * le défaut, pour que l'email décrive la même durée que le filtre SQL. */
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
