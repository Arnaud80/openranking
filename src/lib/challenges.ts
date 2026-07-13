import { createClient } from "@/lib/supabase/server";

/**
 * Crée un défi en respectant la règle métier :
 * - un joueur ne peut avoir plus de N défis "pending" envoyés simultanément
 *   (N défini dans admin_settings, 3 par défaut pour le tennis).
 */
export async function createChallenge(params: {
  challengerId: string;
  opponentId: string;
  sport: string;
}) {
  const supabase = createClient();

  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "max_defis_simultanes_tennis")
    .single();

  const maxSimultane = (settingRow?.valeur as number) ?? 3;

  const { count } = await supabase
    .from("challenges")
    .select("id", { count: "exact", head: true })
    .eq("challenger_id", params.challengerId)
    .eq("statut", "pending");

  if ((count ?? 0) >= maxSimultane) {
    throw new Error(
      `Vous avez déjà ${maxSimultane} défis en attente. Attendez une réponse avant d'en envoyer un nouveau.`
    );
  }

  const { data, error } = await supabase
    .from("challenges")
    .insert({
      challenger_id: params.challengerId,
      opponent_id: params.opponentId,
      sport: params.sport,
      statut: "pending",
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Accepte un défi : le défi accepté passe à "accepted", et tous les
 * autres défis "pending" envoyés par le même challenger sont annulés
 * (règle : le premier défi validé annule les 2 autres).
 */
export async function acceptChallenge(challengeId: string) {
  const supabase = createClient();

  const { data: challenge, error: fetchError } = await supabase
    .from("challenges")
    .select("*")
    .eq("id", challengeId)
    .single();

  if (fetchError || !challenge) throw fetchError ?? new Error("Défi introuvable");

  const { error: acceptError } = await supabase
    .from("challenges")
    .update({ statut: "accepted" })
    .eq("id", challengeId);

  if (acceptError) throw acceptError;

  // Annule les autres défis en attente du même challenger
  await supabase
    .from("challenges")
    .update({ statut: "cancelled" })
    .eq("challenger_id", challenge.challenger_id)
    .eq("statut", "pending")
    .neq("id", challengeId);

  // Création du match associé
  const { data: match, error: matchError } = await supabase
    .from("matches")
    .insert({
      challenge_id: challengeId,
      joueur1_id: challenge.challenger_id,
      joueur2_id: challenge.opponent_id,
      statut: "en_attente",
    })
    .select()
    .single();

  if (matchError) throw matchError;

  await supabase.from("challenges").update({ match_id: match.id }).eq("id", challengeId);

  return match;
}
