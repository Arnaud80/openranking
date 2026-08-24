import { createClient } from "@/lib/supabase/server";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";

export type LigneClassement = {
  profileId: string;
  userId: string;
  rang: number;
  nom: string;
  club: string | null;
  classementFederal: string | null;
  avatarUrl: string | null;
  sexe: "F" | "M" | null;
  elo: number;
  k: number;
  matchs: number;
  /** Variation ELO depuis le match précédent, null si historique insuffisant. */
  delta: number | null;
};

export type Classement = {
  /** Lignes affichées (limitées à `afficher`). */
  lignes: LigneClassement[];
  /** Le top 50 complet (pour retrouver le rang du joueur courant). */
  tous: { profileId: string; userId: string; elo: number; k: number; matchs: number }[];
  /** Au moins une entrée d'historique existe : on peut afficher Δ / mouvement. */
  hasHistory: boolean;
};

/**
 * Classement public tennis : top 50 via la RPC get_classement_tennis
 * (security definer, cf. supabase/schema.sql), qui exclut déjà les comptes
 * supprimés (is_deleted = true) — un simple filtrage côté client après
 * `.limit(50)` casserait la pagination dès qu'un compte du top est
 * supprimé, cf. commentaire de la RPC. Enrichi des deltas ELO calculés
 * depuis elo_history.
 */
export async function getClassement(afficher: number): Promise<Classement> {
  const supabase = createClient();

  const { data } = await supabase.rpc("get_classement_tennis", { p_limit: 50 });

  const rows = ((data ?? []) as any[]).map((r) => ({
    id: r.profile_id,
    user_id: r.user_id,
    elo_rating: r.elo_rating,
    elo_k_factor: r.elo_k_factor,
    nb_matchs_joues: r.nb_matchs_joues,
  }));
  const shown = rows.slice(0, afficher);

  // Lecture publique du pseudo/nom/club via get_public_profiles : une
  // jointure imbriquée classique sur public.users renvoie null pour
  // quiconque n'est pas soi-même (RLS self-only), cf. supabase/schema.sql.
  const profils = await getPublicProfiles(shown.map((r) => r.user_id));

  let histo: any[] = [];
  if (shown.length > 0) {
    const { data: h } = await supabase
      .from("elo_history")
      .select("sport_profile_id, elo_rating, recorded_at")
      .in(
        "sport_profile_id",
        shown.map((r) => r.id)
      )
      .order("recorded_at", { ascending: true });
    histo = h ?? [];
  }

  const parProfil = new Map<string, number[]>();
  for (const h of histo) {
    const liste = parProfil.get(h.sport_profile_id) ?? [];
    liste.push(Number(h.elo_rating));
    parProfil.set(h.sport_profile_id, liste);
  }

  const lignes: LigneClassement[] = shown.map((r, i) => {
    const serie = parProfil.get(r.id);
    const delta = serie && serie.length >= 2 ? serie[serie.length - 1] - serie[serie.length - 2] : null;
    const profil = profils.get(r.user_id);
    return {
      profileId: r.id,
      userId: r.user_id,
      rang: i + 1,
      nom: nomAffiche(profil),
      club: profil?.club ?? null,
      classementFederal: profil?.classement_federal ?? null,
      avatarUrl: profil?.avatar_url ?? null,
      sexe: profil?.sexe ?? null,
      elo: Number(r.elo_rating),
      k: Number(r.elo_k_factor),
      matchs: r.nb_matchs_joues,
      delta,
    };
  });

  return {
    lignes,
    tous: rows.map((r) => ({
      profileId: r.id,
      userId: r.user_id,
      elo: Number(r.elo_rating),
      k: Number(r.elo_k_factor),
      matchs: r.nb_matchs_joues,
    })),
    hasHistory: histo.length > 0,
  };
}
