import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/**
 * Recalcule et attribue les trophées mérités par un joueur (défis, victoires,
 * tournois créés, participations, distance). Appelée après chaque action qui
 * peut faire franchir un palier : fin de match, création de tournoi, inscription.
 * `supabase`/`dryRun` : mêmes paramètres injectables que `applyEloAndClose`
 * (`matches.ts`), qui l'appelle depuis le batch planifié — `check_and_award_trophies`
 * n'a pas de vérification `auth.uid()` (contrairement à `apply_elo_update`),
 * donc le client par défaut fonctionnerait aussi, mais l'injection garde la
 * même écriture (client service-role du batch) et permet de sauter le RPC en
 * dry-run.
 */
export async function awardTrophies(
  userId: string,
  supabase?: AnySupabaseClient,
  dryRun = false
) {
  supabase ??= await createClient();
  if (dryRun) {
    console.log(`[batch:dry-run] attribuerait les trophées mérités par ${userId}`);
    return;
  }
  const { error } = await supabase.rpc("check_and_award_trophies", { p_user_id: userId });
  if (error) throw error;
}
