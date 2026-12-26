"use server";

import { cache } from "react";
import { createClient, utilisateurCourant } from "@/lib/supabase/server";
import { getPublicProfiles, type PublicProfile } from "@/lib/public-profiles";
import { distancesParUtilisateur } from "@/lib/distances";
import { getDefiPossibilite, type DefiPossibilite } from "@/lib/challenges";
import { FORMAT_JEU_PAR_DEFAUT, scoreDuPointDeVue, vainqueurAbandon, vainqueurScore, type FormatJeu } from "@/lib/score";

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

export type JoueurActivite = {
  /** public.users.created_at — création du compte. */
  inscritLe: string;
  /** Plus récente entre la dernière authentification et la dernière
   * activité de session. Null si Supabase n'a aucune des deux. */
  derniereConnexion: string | null;
};

export type PlayerProfile = {
  profile: PublicProfile;
  /** null si le joueur n'a pas encore d'ELO tennis (profil pas encore complété). */
  stats: PlayerProfileStats;
  /** null pour un compte supprimé, ou si la RPC n'a rien renvoyé. */
  activite: JoueurActivite | null;
  /** false pour un visiteur non connecté : les champs de contact de `profile`
   * sont alors systématiquement null (gate côté RPC, cf. get_public_profiles
   * dans schema.sql), pas nécessairement parce que le joueur n'a rien
   * déclaré — permet à l'UI de distinguer "aucun contact" de "connectez-vous
   * pour voir les coordonnées". */
  viewerAuthenticated: boolean;
  /** id de l'utilisateur connecté (null sinon) — permet à PlayerHoverCard de
   * ne pas proposer « Défier » sur son propre profil. */
  viewerId: string | null;
  /** Null si le visiteur n'est pas connecté, regarde sa propre fiche, ou si
   * l'un des deux n'a pas de lieu de jeu. */
  distanceKm: number | null;
  /** null pour un visiteur non connecté ou sur son propre profil (aucun
   * bouton à afficher). Sinon, dit si « Défier » doit être actif et, à
   * défaut, pourquoi — le bouton est alors désactivé plutôt que de laisser
   * l'utilisateur découvrir le refus après le clic. */
  defi: DefiPossibilite | null;
};

export type RecentMatch = {
  id: string;
  adversaireId: string;
  /** Vainqueur déclaré par le score proposé (ou déjà validé) — provisoire,
   * pas encore acquis, tant que `enAttenteValidation` est vrai. */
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
  /** true tant que le score n'a pas encore été validé (statut `en_attente`
   * ou `contre_proposition`) — le résultat affiché (score/victoire) est
   * alors celui *proposé*, pas encore acquis : il ne compte pas dans le
   * classement ELO tant que l'adversaire (ou la validation automatique
   * après 72h) ne l'a pas confirmé. */
  enAttenteValidation: boolean;
};

function lireActivite(data: unknown): JoueurActivite | null {
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row !== "object" || !("inscrit_le" in row)) return null;
  const inscritLe = (row as { inscrit_le?: unknown }).inscrit_le;
  if (typeof inscritLe !== "string" || !inscritLe) return null;
  const derniere = (row as { derniere_connexion?: unknown }).derniere_connexion;
  return {
    inscritLe,
    derniereConnexion: typeof derniere === "string" && derniere ? derniere : null,
  };
}

const lireProfilJoueur = cache(async (userId: string): Promise<PlayerProfile | null> => {
  if (!UUID_RE.test(userId)) return null;
  const supabase = (await createClient());
  const [profils, user] = await Promise.all([getPublicProfiles([userId]), utilisateurCourant()]);
  const profile = profils.get(userId);
  if (!profile) return null;
  const viewerAuthenticated = user != null;
  const viewerId = user?.id ?? null;
  const veutInteraction = viewerId != null && viewerId !== userId;

  // Compte anonymisé : ni ELO ni historique à afficher, cf. src/lib/account.ts.
  // Pas de dates non plus : l'inscription et la dernière connexion sont des
  // données personnelles qu'on ne laisse pas sur « Joueur supprimé ».
  if (profile.is_deleted) {
    // Tombstone strictement minimale : ni statistique, ni date, ni distance,
    // ni action de défi. Seuls l'identifiant technique et le libellé « Joueur
    // supprimé » restent nécessaires à l'historique des adversaires.
    return {
      profile,
      stats: null,
      activite: null,
      viewerAuthenticated,
      viewerId,
      defi: null,
      distanceKm: null,
    };
  }

  const [defi, distances, { data: sp }, { data: activiteRows }, { count: victoires }, { count: defaites }] =
    await Promise.all([
      veutInteraction && viewerId ? getDefiPossibilite(viewerId, userId) : null,
      veutInteraction ? distancesParUtilisateur([userId]) : null,
      supabase
        .from("sport_profiles")
        .select("elo_rating, elo_k_factor, nb_matchs_joues")
        .eq("user_id", userId)
        .eq("sport", "tennis")
        .maybeSingle(),
      supabase.rpc("get_joueur_activite", { p_user_id: userId }),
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
  const activite = lireActivite(activiteRows);
  const distanceKm = distances?.get(userId) ?? null;

  if (!sp) return { profile, stats: null, activite, viewerAuthenticated, viewerId, defi, distanceKm };

  return {
    profile,
    viewerAuthenticated,
    viewerId,
    defi,
    distanceKm,
    activite,
    stats: {
      elo: Number(sp.elo_rating),
      k: Number(sp.elo_k_factor),
      nbMatchsJoues: sp.nb_matchs_joues,
      victoires: victoires ?? 0,
      defaites: defaites ?? 0,
    },
  };
});

/**
 * Profil + stats ELO d'un joueur (carte de survol et /players/[id]).
 * "use server" : appelé directement depuis PlayerHoverCard (client
 * component) au survol. `cache()` déduplique generateMetadata et la page
 * dans la même requête ; le survol, lui, reste un appel distinct.
 */
export async function getPlayerProfile(userId: string): Promise<PlayerProfile | null> {
  return lireProfilJoueur(userId);
}

/** Derniers matchs d'un joueur, toutes origines confondues (défi ou
 * tournoi) — même requête que "Mes derniers matchs" sur /challenges, cf.
 * AGENTS.md, réutilisée ici pour /players/[id]. Couvre les matchs terminés
 * (`valide`/`valide_auto`) **et** ceux dont un score a été proposé mais pas
 * encore validé (`en_attente`/`contre_proposition` avec `score_propose` non
 * null — même critère que `runScoreValidationBatch`, "réellement en attente
 * d'une réaction", pas "Mes matchs à jouer" qui attend une 1ère saisie) :
 * un score proposé disparaissait sinon complètement de l'historique jusqu'à
 * sa validation, ce qui laissait croire à un bug (rien à voir avec le match
 * lui-même) plutôt que montrer un résultat provisoire pas encore acquis. */
export async function getPlayerRecentMatches(userId: string, limit = 10): Promise<RecentMatch[]> {
  if (!UUID_RE.test(userId)) return [];
  const supabase = (await createClient());
  const { data } = await supabase
    .from("matches")
    .select(
      "id, joueur1_id, joueur2_id, statut, score_propose, vainqueur_id, abandon_par_id, updated_at, date_jouee, format_jeu, tournament:tournament_id(format_jeu)"
    )
    .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`)
    .in("statut", ["valide", "valide_auto", "en_attente", "contre_proposition"])
    .not("score_propose", "is", null)
    .order("updated_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((m: any) => {
    const formatJeu = (m.format_jeu ?? m.tournament?.format_jeu ?? FORMAT_JEU_PAR_DEFAUT) as FormatJeu;
    const enAttenteValidation = m.statut === "en_attente" || m.statut === "contre_proposition";
    // Un match terminé lit son vainqueur déjà figé (jamais recalculé, cf.
    // AGENTS.md) ; un match encore en attente n'a pas de vainqueur_id posé,
    // donc on le dérive du score proposé — même calcul que "Score à
    // valider" sur /challenges, résultat provisoire par définition ici.
    const vainqueurId = enAttenteValidation
      ? m.abandon_par_id
        ? vainqueurAbandon(m.abandon_par_id, m.joueur1_id, m.joueur2_id)
        : vainqueurScore(m.score_propose, m.joueur1_id, m.joueur2_id, formatJeu)
      : m.vainqueur_id;
    return {
      id: m.id,
      adversaireId: m.joueur1_id === userId ? m.joueur2_id : m.joueur1_id,
      victoire: vainqueurId === userId,
      abandon: Boolean(m.abandon_par_id),
      // Toujours affiché du point de vue du vainqueur (cf. AGENTS.md, convention 2026-07-30) —
      // repli sur le score brut si le vainqueur n'a pas pu être déterminé (score historique
      // illisible, cf. AGENTS.md).
      score: vainqueurId ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === vainqueurId) : m.score_propose,
      updatedAt: m.updated_at,
      dateJouee: m.date_jouee,
      formatJeu,
      enAttenteValidation,
    };
  });
}
