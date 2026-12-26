import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Suppression de compte = anonymisation en place + bannissement auth, jamais
 * un hard-delete de la ligne public.users ou de auth.users : joueur1_id/
 * joueur2_id (matches), challenger_id/opponent_id (challenges),
 * organisateur_id (tournaments) référencent tous public.users(id) ON DELETE
 * CASCADE — supprimer réellement la ligne effacerait l'historique des
 * AUTRES joueurs impliqués dans ces matchs/défis/tournois. classement_federal
 * et sport_profiles/elo_history sont volontairement conservés : ils
 * alimentent le calcul ELO d'autres joueurs et l'affichage de leur propre
 * historique. Tout passe par le client service-role (createAdminClient) plutôt
 * que par le client de session : c'est une opération administrative, pas une
 * action RLS classique de l'utilisateur sur ses propres lignes.
 *
 * matches.propose_par_id/vainqueur_id/abandon_par_id référencent
 * public.users(id) sans ON DELETE explicite (donc RESTRICT) — sans
 * conséquence ici puisqu'on ne fait jamais de vrai DELETE sur la ligne.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const admin = createAdminClient();

  // a. Garde-fou : impossible de supprimer son compte en organisant un
  // tournoi non terminé (pas de colonne de statut sur tournaments — un
  // tournoi est considéré terminé si tous ses matchs sont dans un statut
  // terminal, même logique que tournaments/[id]/page.tsx).
  const { data: tournois, error: tournoisError } = await admin
    .from("tournaments")
    .select("id, nom, matches(statut)")
    .eq("organisateur_id", userId);
  if (tournoisError) throw tournoisError;

  const TERMINAUX = ["valide", "valide_auto", "annule"];
  const nonTermine = (t: { matches: { statut: string }[] | null }) =>
    !t.matches?.length || t.matches.some((m) => !TERMINAUX.includes(m.statut));

  if ((tournois ?? []).some(nonTermine)) {
    throw new Error(
      "Vous organisez un tournoi non terminé. Terminez-le ou annulez-le avant de supprimer votre compte."
    );
  }

  // b. Défis en attente : annulés côté envoyé, refusés côté reçu — le
  // compte ne pourra plus y répondre après suppression.
  const { error: challengesEnvoyesError } = await admin
    .from("challenges")
    .update({ statut: "cancelled" })
    .eq("challenger_id", userId)
    .eq("statut", "pending");
  if (challengesEnvoyesError) throw challengesEnvoyesError;

  const { error: challengesRecusError } = await admin
    .from("challenges")
    .update({ statut: "refused" })
    .eq("opponent_id", userId)
    .eq("statut", "pending");
  if (challengesRecusError) throw challengesRecusError;

  const { error: invitationsError } = await admin
    .from("invitations")
    .update({ statut: "annulee" })
    .eq("created_by_id", userId)
    .eq("statut", "en_attente");
  if (invitationsError) throw invitationsError;

  const { error: propositionsError } = await admin
    .from("match_proposals")
    .update({ statut: "annulee" })
    .eq("auteur_id", userId)
    .eq("statut", "en_attente");
  if (propositionsError) throw propositionsError;

  // c. Matchs en cours (score pas encore validé) : annulés. Un match déjà
  // validé reste inchangé, il fait partie de l'historique ELO définitif de
  // l'autre joueur.
  const { data: mesMatches, error: matchesError } = await admin
    .from("matches")
    .select("id, statut")
    .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`);
  if (matchesError) throw matchesError;

  const matchesAAnnuler = (mesMatches ?? []).filter((m) => !TERMINAUX.includes(m.statut));
  for (const m of matchesAAnnuler) {
    const { error } = await admin.from("matches").update({ statut: "annule" }).eq("id", m.id);
    if (error) throw error;
  }

  // d. Anonymisation de la ligne public.users. La fiche du catalogue clubs
  // n'est pas supprimée : d'autres joueurs peuvent encore y être rattachés.
  const suffix = userId.slice(0, 8);
  const { error: updateError } = await admin
    .from("users")
    .update({
      pseudo: `deleted_${suffix}`, // unique not null : ne peut pas être null
      nom: null,
      prenom: null,
      email: null,
      telephone: null,
      whatsapp: null,
      facebook: null,
      contact_prefere: null,
      club: null,
      club_id: null,
      ancre_geo: null,
      code_postal: null,
      commune: null,
      latitude: null,
      longitude: null,
      numero_licence: null,
      avatar_url: null,
      avatar_source: null,
      optin_whatsapp_communaute: false,
      optin_whatsapp_invite_envoye_at: null,
      is_deleted: true,
      deleted_at: new Date().toISOString(),
    })
    .eq("id", userId);
  if (updateError) throw updateError;

  // Retire aussi l'objet public résiduel : mettre avatar_url à null ne rend
  // pas son URL Storage inaccessible à quiconque l'a déjà copiée. Best-effort
  // car l'anonymisation et le bannissement déjà engagés ne doivent pas être
  // interrompus par une indisponibilité du Storage.
  const { error: avatarError } = await admin.storage.from("avatars").remove([`${userId}/avatar.jpg`]);
  if (avatarError) console.error("[compte] suppression de l'avatar Storage échouée :", avatarError);

  // L'anonymisation ne supprime pas la ligne users : les notifications
  // resteraient branchées sur ce compte. On les retire explicitement.
  const { error: pushError } = await admin.from("push_subscriptions").delete().eq("user_id", userId);
  if (pushError) throw pushError;
  for (const table of ["player_reminder_deliveries", "player_reminder_state"]) {
    const { error } = await admin.from(table).delete().eq("user_id", userId);
    if (error) throw error;
  }

  // e. Bannissement du compte auth (pas de suppression, cf. commentaire
  // ci-dessus) — email remplacé par une adresse .invalid (RFC 2606, non
  // délivrable) pour libérer l'email d'origine et retirer la PII de
  // auth.users aussi.
  const { error: banError } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: "876000h", // ~100 ans, effectivement permanent
    email: `deleted+${userId}@openranking.invalid`,
    user_metadata: {},
  });
  if (banError) throw banError;
}
