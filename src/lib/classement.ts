import { createClient } from "@/lib/supabase/server";
import { deltaDepuisHistorique, derniersPointsParProfil } from "@/lib/elo";
import { nomAffiche } from "@/lib/format";
import { distancesParUtilisateur } from "@/lib/distances";
import { getPublicProfiles } from "@/lib/public-profiles";
import { type AncreGeo, type RayonKm } from "@/lib/geo";
import { offsetCentre } from "@/lib/classement-page";

export type LigneClassement = {
  profileId: string;
  userId: string;
  rang: number;
  nom: string;
  club: string | null;
  commune: string | null;
  ancreGeo: AncreGeo | null;
  /** Null sans visiteur connecté, sans ancre, ou sur sa propre ligne. */
  distanceKm: number | null;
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
  /** Lignes de la fenêtre demandée. */
  lignes: LigneClassement[];
  /** Effectif du classement, toutes pages confondues. */
  total: number;
  /** Décalage réellement utilisé pour cette fenêtre (0 = le premier du classement). */
  offset: number;
  /** Au moins une entrée d'historique existe sur cette page : on peut afficher Δ / mouvement. */
  hasHistory: boolean;
};

/**
 * Une page du classement public tennis, via la RPC get_classement_tennis
 * (security definer, cf. supabase/schema.sql). Elle exclut déjà les comptes
 * supprimés (is_deleted = true) et les inscrits sans match validé dont
 * l'inscription et la dernière demande de défi datent de plus de
 * `delai_sans_match_mois` — le filtre reste en SQL pour que la pagination
 * ne se décale pas quand un compte sort du classement. Enrichi des deltas
 * ELO calculés depuis elo_history (elo_avant du dernier point, cf. migration 029).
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
function pointsDepuisLignes(
  rows: { sport_profile_id: string; elo_rating: number | string; elo_avant?: number | string | null }[]
): PointHistoriqueLu[] {
  return rows.map((h) => ({
    sportProfileId: h.sport_profile_id,
    elo: Number(h.elo_rating),
    eloAvant: h.elo_avant == null ? null : Number(h.elo_avant),
  }));
}

/**
 * Historique borné. `limite` ne garde que les derniers points de chaque
 * profil (2 suffisent au delta du classement, 24 à la courbe d'accueil) :
 * la RPC `derniers_points_elo` évite de rapatrier toute la carrière.
 * Sans la fonction (migration pas encore appliquée), on relit la table
 * et on tronque ici.
 */
export async function lireHistoriqueElo(
  supabase: Awaited<ReturnType<typeof createClient>>,
  profileIds: string[],
  limite?: number
): Promise<PointHistoriqueLu[]> {
  if (profileIds.length === 0) return [];

  if (limite != null) {
    const rpc = await supabase.rpc("derniers_points_elo", {
      p_profile_ids: profileIds,
      p_limite: Math.min(24, Math.max(1, Math.floor(limite))),
    });
    if (!rpc.error) return pointsDepuisLignes(rpc.data ?? []);
    const message = String(rpc.error.message ?? "");
    const inconnue = rpc.error.code === "PGRST202" || message.includes("derniers_points_elo");
    if (!inconnue) console.error(rpc.error);
  }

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
        return pointsDepuisLignes(repli.data ?? []);
      })()
    : pointsDepuisLignes(avecAvant.data ?? []);

  return limite == null ? lignes : derniersPointsParProfil(lignes, limite);
}

type LigneRpc = {
  profile_id: string;
  user_id: string;
  elo_rating: number;
  elo_k_factor: number;
  nb_matchs_joues: number;
  total: number | string | null;
};

/** Rang national, null si le joueur n'est pas dans le classement. */
export async function lireRangClassement(userId: string): Promise<number | null> {
  const supabase = (await createClient());
  const { data, error } = await supabase.rpc("rang_classement_tennis", { p_user_id: userId });
  if (error) throw error;
  return data == null ? null : Number(data);
}

export type FiltreLieu = {
  commune?: string | null;
  clubId?: string | null;
  /** Un joueur précis. La place affichée est alors son rang national. */
  userId?: string | null;
};

function paramsLieu(filtre?: FiltreLieu): { p_commune?: string; p_club_id?: string; p_user_id?: string } {
  const params: { p_commune?: string; p_club_id?: string; p_user_id?: string } = {};
  const commune = filtre?.commune?.trim();
  if (commune) params.p_commune = commune;
  if (filtre?.clubId) params.p_club_id = filtre.clubId;
  if (filtre?.userId) params.p_user_id = filtre.userId;
  return params;
}

export async function getClassement(
  offsetDemande: number,
  taille: number,
  filtre?: FiltreLieu
): Promise<Classement> {
  const supabase = (await createClient());
  const taillePage = Math.min(Math.max(Math.floor(taille), 1), 500);
  const offset = Math.max(0, Math.floor(offsetDemande));

  const lire = async (limite: number, decalage: number) => {
    const { data, error } = await supabase.rpc("get_classement_tennis", {
      p_limit: limite,
      p_offset: decalage,
      ...paramsLieu(filtre),
    });
    if (error) throw error;
    return (data ?? []) as LigneRpc[];
  };

  let rows = await lire(taillePage, offset);
  // Une page au-delà de la fin ne renvoie aucune ligne, donc plus de `total`.
  // On relit la première ligne pour connaître l'effectif et rediriger.
  let total = rows.length > 0 ? Number(rows[0].total) : 0;
  if (rows.length === 0 && offset > 0) {
    const tete = await lire(1, 0);
    total = tete.length > 0 ? Number(tete[0].total) : 0;
    rows = [];
  }
  if (!Number.isFinite(total)) total = rows.length;

  // Profils, distances et deltas sont indépendants une fois la page
  // connue : les enchaîner ajoutait trois allers-retours à chaque classement.
  const userIds = rows.map((r) => r.user_id);
  const profileIds = rows.map((r) => r.profile_id);
  const [profils, distances, histo] = await Promise.all([
    getPublicProfiles(userIds),
    distancesParUtilisateur(userIds),
    lireHistoriqueElo(supabase, profileIds, 2),
  ]);

  const parProfil = new Map<string, { elo: number; eloAvant: number | null }[]>();
  for (const h of histo) {
    const liste = parProfil.get(h.sportProfileId) ?? [];
    liste.push({ elo: h.elo, eloAvant: h.eloAvant });
    parProfil.set(h.sportProfileId, liste);
  }

  const lignes: LigneClassement[] = rows.map((r, i) => {
    const serie = parProfil.get(r.profile_id) ?? [];
    const delta = deltaDepuisHistorique(serie);
    const profil = profils.get(r.user_id);
    return {
      profileId: r.profile_id,
      userId: r.user_id,
      rang: offset + i + 1,
      nom: nomAffiche(profil),
      club: profil?.club ?? null,
      commune: profil?.commune ?? null,
      ancreGeo: profil?.ancre_geo ?? null,
      distanceKm: distances.get(r.user_id) ?? null,
      classementFederal: profil?.classement_federal ?? null,
      avatarUrl: profil?.avatar_url ?? null,
      sexe: profil?.sexe ?? null,
      elo: Number(r.elo_rating),
      k: Number(r.elo_k_factor),
      matchs: r.nb_matchs_joues,
      delta,
    };
  });

  if (filtre?.userId && lignes.length === 1 && lignes[0].userId === filtre.userId) {
    const rang = await lireRangClassement(filtre.userId);
    if (rang != null) lignes[0].rang = rang;
  }

  return {
    lignes,
    total,
    offset,
    hasHistory: histo.length > 0,
  };
}

/**
 * Fenêtre affichée. Sans `page`, un joueur classé est centré ; sinon la page
 * numérotée part du haut du classement. Le centrage est recalculé une fois
 * l'effectif connu, pour ne pas dépasser la fin de la liste.
 */
export async function fenetreClassement(args: {
  rang: number | null;
  page: number | null;
  taille: number;
}): Promise<Classement> {
  const offsetInitial =
    args.page == null ? offsetCentre(args.rang ?? 0, args.taille) : (args.page - 1) * args.taille;
  const premier = await getClassement(offsetInitial, args.taille);
  if (args.page != null || args.rang == null) return premier;
  const cible = offsetCentre(args.rang, args.taille, premier.total);
  if (cible === premier.offset) return premier;
  return getClassement(cible, args.taille);
}

type LigneProximite = {
  profile_id: string;
  user_id: string;
  elo_rating: number;
  elo_k_factor: number;
  nb_matchs_joues: number;
  distance_km: number;
  club: string | null;
  commune: string | null;
  ancre_geo: AncreGeo | null;
  rang: number;
};

/**
 * Joueurs dans un rayon.
 * `classement` (accueil et « Lancer un défi ») garde l'ordre ELO et numérote
 * 1, 2, 3… dans ce rayon : le 15e national peut être 7e à 10 km. `distance`
 * trie du plus proche au plus loin.
 */
export async function getProximite(
  rayon: RayonKm,
  filtre?: FiltreLieu,
  ordre: "classement" | "distance" = "distance"
): Promise<
  | { ok: true; lignes: LigneClassement[]; hasHistory: boolean }
  | { ok: false; ancreManquante: boolean }
> {
  const supabase = (await createClient());
  const { data, error } = await supabase.rpc("joueurs_a_proximite", {
    p_rayon_km: rayon,
    p_ordre: ordre,
    ...paramsLieu(filtre),
  });
  if (error) {
    const message = typeof error.message === "string" ? error.message : "";
    return { ok: false, ancreManquante: message.toLowerCase().includes("lieu de jeu") };
  }

  const rows = (data ?? []) as LigneProximite[];
  const [profils, histo] = await Promise.all([
    getPublicProfiles(rows.map((r) => r.user_id)),
    lireHistoriqueElo(
      supabase,
      rows.map((r) => r.profile_id),
      2
    ),
  ]);
  const parProfil = new Map<string, { elo: number; eloAvant: number | null }[]>();
  for (const h of histo) {
    const liste = parProfil.get(h.sportProfileId) ?? [];
    liste.push({ elo: h.elo, eloAvant: h.eloAvant });
    parProfil.set(h.sportProfileId, liste);
  }
  const tries =
    ordre === "classement"
      ? [...rows].sort((a, b) => Number(a.rang) - Number(b.rang) || a.user_id.localeCompare(b.user_id))
      : rows;
  const lignes: LigneClassement[] = tries.map((r, i) => {
    const profil = profils.get(r.user_id);
    return {
      profileId: r.profile_id,
      userId: r.user_id,
      rang: i + 1,
      nom: nomAffiche(profil),
      club: r.club ?? profil?.club ?? null,
      commune: r.commune,
      ancreGeo: r.ancre_geo,
      distanceKm: r.distance_km,
      classementFederal: profil?.classement_federal ?? null,
      avatarUrl: profil?.avatar_url ?? null,
      sexe: profil?.sexe ?? null,
      elo: Number(r.elo_rating),
      k: Number(r.elo_k_factor),
      matchs: r.nb_matchs_joues,
      delta: deltaDepuisHistorique(parProfil.get(r.profile_id) ?? []),
    };
  });
  return { ok: true, lignes, hasHistory: histo.length > 0 };
}
