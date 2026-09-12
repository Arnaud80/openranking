"use server";

import { createClient } from "@/lib/supabase/server";
import { getPublicProfiles, type PublicProfile } from "@/lib/public-profiles";
import { getDefiPossibilite, type DefiPossibilite } from "@/lib/challenges";
import { FORMAT_JEU_PAR_DEFAUT, scoreDuPointDeVue, type FormatJeu } from "@/lib/score";

/** Le userId venant du client est interpolé dans des filtres `.or(...)`
 * PostgREST : on refuse tout ce qui n'est pas un UUID pour éviter une
 * altération de la sémantique du filtre (faille L2). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PlayerProfileStats = {
  elo: number;
  k: number;
  nbMatchsJoues: number;
  victoires: number;
  defaites: number;
} | null;

export type PlayerProfile = {
  profile: PublicProfile;
  /** null si le joueur n'a pas encore d'ELO tennis (profil pas encore complété). */
  stats: PlayerProfileStats;
  /** false pour un visiteur non connecté : les champs de contact de `profile`
   * sont alors systématiquement null (gate côté RPC, cf. get_public_profiles
   * dans schema.sql), pas nécessairement parce que le joueur n'a rien
   * déclaré — permet à l'UI de distinguer "aucun contact" de "connectez-vous
   * pour voir les coordonnées". */
  viewerAuthenticated: boolean;
  /** id de l'utilisateur connecté (null sinon) — permet à PlayerHoverCard de
   * ne pas proposer « Défier » sur son propre profil. */
  viewerId: string | null;
  /** null pour un visiteur non connecté ou sur son propre profil (aucun
   * bouton à afficher). Sinon, dit si « Défier » doit être actif et, à
   * défaut, pourquoi — le bouton est alors désactivé plutôt que de laisser
   * l'utilisateur découvrir le refus après le clic. */
  defi: DefiPossibilite | null;
};

export type RecentMatch = {
  id: string;
  adversaireId: string;
  victoire: boolean;
  abandon: boolean;
  score: string;
  updatedAt: string;
  /** Date réelle de la rencontre (matches.date_jouee, cf. migration 023) —
   * null pour un match saisi avant son introduction. Préférer cette valeur à
   * updatedAt pour l'affichage quand elle est présente : updatedAt reflète
   * la date de validation du score, pas celle du match. */
  dateJouee: string | null;
  /** Format de jeu de ce match (cf. src/lib/score.ts) — celui du tournoi
   * s'il en appartient un, sinon celui choisi à la 1ère saisie de score
   * (matches.format_jeu), sinon le format par défaut. */
  formatJeu: FormatJeu;
};

/**
 * Profil + stats ELO d'un joueur (carte de survol et /players/[id]).
 * "use server" : appelé directement depuis PlayerHoverCard (client
 * component) au survol, sans dupliquer cette logique côté navigateur —
 * même pattern que les autres fonctions de src/lib pour le profil public
 * (get_public_profiles, cf. src/lib/public-profiles.ts).
 */
export async function getPlayerProfile(userId: string): Promise<PlayerProfile | null> {
  if (!UUID_RE.test(userId)) return null;
  const supabase = createClient();
  const [profils, { data: auth }] = await Promise.all([getPublicProfiles([userId]), supabase.auth.getUser()]);
  const profile = profils.get(userId);
  if (!profile) return null;
  const viewerAuthenticated = auth.user != null;
  const viewerId = auth.user?.id ?? null;
  const defi = viewerId && viewerId !== userId ? await getDefiPossibilite(viewerId, userId) : null;

  // Compte anonymisé : ni ELO ni historique à afficher, cf. src/lib/account.ts.
  if (profile.is_deleted) return { profile, stats: null, viewerAuthenticated, viewerId, defi };

  const { data: sp } = await supabase
    .from("sport_profiles")
    .select("elo_rating, elo_k_factor, nb_matchs_joues")
    .eq("user_id", userId)
    .eq("sport", "tennis")
    .maybeSingle();

  if (!sp) return { profile, stats: null, viewerAuthenticated, viewerId, defi };

  const [{ count: victoires }, { count: defaites }] = await Promise.all([
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`)
      .in("statut", ["valide", "valide_auto"])
      .eq("vainqueur_id", userId),
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`)
      .in("statut", ["valide", "valide_auto"])
      .not("vainqueur_id", "is", null)
      .neq("vainqueur_id", userId),
  ]);

  return {
    profile,
    viewerAuthenticated,
    viewerId,
    defi,
    stats: {
      elo: Number(sp.elo_rating),
      k: Number(sp.elo_k_factor),
      nbMatchsJoues: sp.nb_matchs_joues,
      victoires: victoires ?? 0,
      defaites: defaites ?? 0,
    },
  };
}

/** Derniers matchs terminés d'un joueur, toutes origines confondues (défi ou
 * tournoi) — même requête que "Mes derniers matchs" sur /challenges, cf.
 * CLAUDE.md, réutilisée ici pour /players/[id]. */
export async function getPlayerRecentMatches(userId: string, limit = 10): Promise<RecentMatch[]> {
  if (!UUID_RE.test(userId)) return [];
  const supabase = createClient();
  const { data } = await supabase
    .from("matches")
    .select(
      "id, joueur1_id, joueur2_id, score_propose, vainqueur_id, abandon_par_id, updated_at, date_jouee, format_jeu, tournament:tournament_id(format_jeu)"
    )
    .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`)
    .in("statut", ["valide", "valide_auto"])
    .order("updated_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((m: any) => ({
    id: m.id,
    adversaireId: m.joueur1_id === userId ? m.joueur2_id : m.joueur1_id,
    victoire: m.vainqueur_id === userId,
    abandon: Boolean(m.abandon_par_id),
    // Toujours affiché du point de vue du vainqueur (cf. CLAUDE.md, convention 2026-07-30).
    score: scoreDuPointDeVue(m.score_propose, m.joueur1_id === m.vainqueur_id),
    updatedAt: m.updated_at,
    dateJouee: m.date_jouee,
    formatJeu: (m.format_jeu ?? m.tournament?.format_jeu ?? FORMAT_JEU_PAR_DEFAUT) as FormatJeu,
  }));
}
