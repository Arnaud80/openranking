import { createClient } from "@/lib/supabase/server";

export type BaremeClassementFederal = { classement_federal: string; elo_initial: number };

/** Barème classement fédéral -> ELO de départ (federal_ranking_elo_mapping),
 * du plus faible au plus fort — partagé par /aide (tableau de correspondance)
 * et tout sélecteur de classement fédéral (/signup, /profile). Server-only
 * (passe par le client Supabase à cookies) : la mise en options pour un
 * <select>, elle, est dans src/lib/format.ts (optionsClassementFederal) pour
 * rester importable depuis un composant client sans next/headers. */
export async function getBaremeClassementFederal(): Promise<BaremeClassementFederal[]> {
  const supabase = (await createClient());
  const { data } = await supabase
    .from("federal_ranking_elo_mapping")
    .select("classement_federal, elo_initial")
    .order("elo_initial", { ascending: true });
  return data ?? [];
}
