import { createClient } from "@/lib/supabase/server";
import { getPublicProfiles } from "@/lib/public-profiles";
import { formatDate, nomAffiche } from "@/lib/format";
import { emailTemplate, getUserEmail, sendEmail } from "@/lib/email";
import { siteOrigin } from "@/lib/site";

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

  const [profils, opponentEmail] = await Promise.all([
    getPublicProfiles([params.challengerId]),
    getUserEmail(params.opponentId),
  ]);
  const challengerNom = nomAffiche(profils.get(params.challengerId));
  const echeance = formatDate(data.expires_at);
  await sendEmail(
    opponentEmail,
    `Nouveau défi de ${challengerNom}`,
    emailTemplate(
      "Vous avez reçu un défi",
      `<strong>${challengerNom}</strong> vous a défié sur Openranking. ${echeance ? `Répondez avant le ${echeance}.` : "Répondez avant l'expiration du défi."}`,
      `${siteOrigin()}/challenges`,
      "Voir le défi"
    )
  );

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

  const [profils, challengerEmail] = await Promise.all([
    getPublicProfiles([challenge.opponent_id]),
    getUserEmail(challenge.challenger_id),
  ]);
  const opponentNom = nomAffiche(profils.get(challenge.opponent_id));
  await sendEmail(
    challengerEmail,
    `${opponentNom} a accepté votre défi`,
    emailTemplate(
      "Défi accepté",
      `<strong>${opponentNom}</strong> a accepté votre défi. Le match est lancé, à vous de jouer !`,
      `${siteOrigin()}/challenges`,
      "Voir le match"
    )
  );

  return match;
}

/**
 * Refuse un défi reçu : réservé à l'adversaire (le `.eq("opponent_id", ...)`
 * agit comme garde-fou, même si la RLS l'empêcherait déjà). Notifie le
 * challenger par email.
 */
export async function refuseChallenge(challengeId: string, opponentId: string) {
  const supabase = createClient();

  const { data: challenge, error: fetchError } = await supabase
    .from("challenges")
    .select("challenger_id")
    .eq("id", challengeId)
    .eq("opponent_id", opponentId)
    .single();
  if (fetchError || !challenge) throw fetchError ?? new Error("Défi introuvable");

  const { error } = await supabase
    .from("challenges")
    .update({ statut: "refused" })
    .eq("id", challengeId)
    .eq("opponent_id", opponentId);
  if (error) throw error;

  const [profils, challengerEmail] = await Promise.all([
    getPublicProfiles([opponentId]),
    getUserEmail(challenge.challenger_id),
  ]);
  const opponentNom = nomAffiche(profils.get(opponentId));
  await sendEmail(
    challengerEmail,
    `${opponentNom} a refusé votre défi`,
    emailTemplate(
      "Défi refusé",
      `<strong>${opponentNom}</strong> a refusé votre défi. Vous pouvez en lancer un autre.`,
      `${siteOrigin()}/challenges/new`,
      "Lancer un défi"
    )
  );
}
