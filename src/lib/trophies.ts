import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/**
 * Recalcule et attribue les trophées mérités par un joueur (défis, victoires,
 * tournois créés, participations, distance). Appelée après chaque action qui
 * peut faire franchir un palier : fin de match, création de tournoi, inscription.
 * `supabase`/`dryRun` : mêmes paramètres injectables que `applyEloAndClose`
 * (`matches.ts`). Depuis 1.13.2, `check_and_award_trophies` est réservée au
 * service-role : le client par défaut est donc admin, jamais une session
 * navigateur. L'injection permet au batch de partager ce client et au dry-run
 * de sauter le RPC sans écrire.
 */
export async function awardTrophies(
  userId: string,
  supabase?: AnySupabaseClient,
  dryRun = false
) {
  // check_and_award_trophies est réservée au service-role depuis 1.13.2 :
  // ne jamais retomber sur le client à session utilisateur.
  supabase ??= createAdminClient();
  if (dryRun) {
    console.log(`[batch:dry-run] attribuerait les trophées mérités par ${userId}`);
    return;
  }
  const { error } = await supabase.rpc("check_and_award_trophies", { p_user_id: userId });
  if (error) throw error;
}
