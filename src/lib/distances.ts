import { createClient, utilisateurCourant } from "@/lib/supabase/server";

type LigneDistance = {
  user_id: string;
  distance_km: number | null;
};

/**
 * Distances (km entiers) entre le visiteur connecté et des joueurs.
 * Vide si personne n'est connecté, ou si la RPC n'a pas de coordonnées pour
 * le visiteur : l'affichage retombe alors sur le club ou la commune seuls.
 * Découpe par 200, plafond de `distances_joueurs`.
 */
export async function distancesParUtilisateur(userIds: string[]): Promise<Map<string, number | null>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const supabase = (await createClient());
  const user = await utilisateurCourant();
  if (!user) return new Map();

  const distances = new Map<string, number | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const tranche = ids.slice(i, i + 200);
    const { data, error } = await supabase.rpc("distances_joueurs", { p_user_ids: tranche });
    if (error) {
      console.error(error);
      return distances;
    }
    for (const row of (data ?? []) as LigneDistance[]) {
      distances.set(row.user_id, row.distance_km);
    }
  }
  return distances;
}

export async function avecDistances<T extends { userId: string }>(
  joueurs: T[]
): Promise<(T & { distanceKm: number | null })[]> {
  const distances = await distancesParUtilisateur(joueurs.map((j) => j.userId));
  return joueurs.map((j) => ({ ...j, distanceKm: distances.get(j.userId) ?? null }));
}
