import { createClient } from "@/lib/supabase/server";

/**
 * Recalcule et attribue les trophées mérités par un joueur (défis, victoires,
 * tournois créés, participations, distance). Appelée après chaque action qui
 * peut faire franchir un palier : fin de match, création de tournoi, inscription.
 */
export async function awardTrophies(userId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("check_and_award_trophies", { p_user_id: userId });
  if (error) throw error;
}
