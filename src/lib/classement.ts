import { createClient } from "@/lib/supabase/server";
import { deltaDepuisHistorique } from "@/lib/elo";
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
  /** Écart du dernier match validé, null sans match ou si la cote d'avant est inconnue. */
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
 * supprimés (is_deleted = true) et les inscrits sans match validé dont
 * l'inscription et la dernière demande de défi datent de plus de
 * `delai_sans_match_mois` — un simple filtrage côté client après
 * `.limit(50)` casserait la pagination dès qu'un compte du top est
 * retiré, cf. commentaire de la RPC. Enrichi des deltas ELO calculés
 * depuis elo_history (elo_avant du dernier point, cf. migration 029).
 */
export type PointHistoriqueLu = {
  sportProfileId: string;
  elo: number;
  eloAvant: number | null;
};

/**
 * Historique ELO de plusieurs profils, du plus ancien au plus récent.
 * Si la colonne `elo_avant` n'est pas encore migrée, relit sans elle :
 * les deltas déjà calculables sur deux points restent affichés.
 */
export async function lireHistoriqueElo(
  supabase: ReturnType<typeof createClient>,
  profileIds: string[]
): Promise<PointHistoriqueLu[]> {
  if (profileIds.length === 0) return [];

  const avecAvant = await supabase
    .from("elo_history")
    .select("sport_profile_id, elo_rating, elo_avant, recorded_at")
    .in("sport_profile_id", profileIds)
    .order("recorded_at", { ascending: true })
    .order("id", { ascending: true });

  const lignes = avecAvant.error
    ? await (async () => {
        const message = String(avecAvant.error.message ?? "");
        if (!message.includes("elo_avant")) return [];
        const repli = await supabase
          .from("elo_history")
          .select("sport_profile_id, elo_rating, recorded_at")
          .in("sport_profile_id", profileIds)
          .order("recorded_at", { ascending: true })
          .order("id", { ascending: true });
        return (repli.data ?? []).map((h) => ({
          sportProfileId: h.sport_profile_id as string,
          elo: Number(h.elo_rating),
          eloAvant: null as number | null,
        }));
      })()
    : (avecAvant.data ?? []).map((h) => ({
        sportProfileId: h.sport_profile_id as string,
        elo: Number(h.elo_rating),
        eloAvant: h.elo_avant == null ? null : Number(h.elo_avant),
      }));

  return lignes;
}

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

  const histo = await lireHistoriqueElo(
    supabase,
    shown.map((r) => r.id)
  );

  const parProfil = new Map<string, { elo: number; eloAvant: number | null }[]>();
  for (const h of histo) {
    const liste = parProfil.get(h.sportProfileId) ?? [];
    liste.push({ elo: h.elo, eloAvant: h.eloAvant });
    parProfil.set(h.sportProfileId, liste);
  }

  const lignes: LigneClassement[] = shown.map((r, i) => {
    const serie = parProfil.get(r.id) ?? [];
    const delta = deltaDepuisHistorique(serie);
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
