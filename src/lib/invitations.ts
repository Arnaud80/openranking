import { createClient } from "@/lib/supabase/server";
import { blocMessagePersonnel, echapperHtml, emailTemplate, notifierJoueur, sendPlayerEmail } from "@/lib/email";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { siteOrigin } from "@/lib/site";

export type InvitationKind = "challenge" | "tournament" | "match";

export type InvitationPreview = {
  kind: InvitationKind;
  statut: "en_attente" | "reclaimee" | "annulee" | "expiree";
  expires_at: string;
  created_by_id: string;
  resource_id: string;
  challenge_message: string | null;
  tournament_nom: string | null;
  match_score: string | null;
  match_date_jouee: string | null;
  match_format_jeu: string | null;
  match_vainqueur_est_auteur: boolean | null;
  match_abandon_par: "auteur" | "invite" | null;
  match_message_score: string | null;
};

export type InvitationPending = {
  token: string;
  resource_id: string;
  invited_email: string | null;
  kind: InvitationKind;
};

export function cheminInvitation(token: string): string {
  return `/i/${token}`;
}

export async function urlInvitation(token: string): Promise<string> {
  return `${(await siteOrigin())}${cheminInvitation(token)}`;
}

export async function getInvitationPreview(token: string): Promise<InvitationPreview | null> {
  const supabase = (await createClient());
  const { data, error } = await supabase.rpc("get_invitation_preview", { p_token: token });
  if (error) throw new Error(error.message);
  if (!data) return null;
  return data as InvitationPreview;
}

export function invitationEncoreValable(preview: InvitationPreview): boolean {
  if (preview.statut !== "en_attente") return false;
  return new Date(preview.expires_at).getTime() > Date.now();
}

/**
 * Rattache le compte courant au défi / tournoi identifié par le jeton.
 * Mixité, anti-doublon et pose de opponent_id / invited_user_id sont dans
 * la RPC (l'appelant n'est pas encore opponent, la RLS UPDATE de
 * challenges ne lui permettrait pas d'écrire). Pour un tournoi, l'appelant
 * enchaîne sur confirmRegistration (inscription, deadline) — pas importé
 * ici pour éviter un cycle avec tournaments.ts.
 */
export async function claimInvitation(
  token: string,
  userId: string
): Promise<{ kind: InvitationKind; resource_id: string; match_id?: string | null }> {
  const supabase = (await createClient());
  const { data, error } = await supabase.rpc("claim_invitation", { p_token: token });
  if (error) throw new Error(error.message);
  const resultat = data as {
    ok?: boolean;
    erreur?: string;
    kind?: InvitationKind;
    resource_id?: string;
    match_id?: string | null;
  } | null;
  if (!resultat || resultat.ok === false) {
    throw new Error(resultat?.erreur ?? "Impossible de réclamer cette invitation.");
  }
  if (!resultat.kind || !resultat.resource_id) {
    throw new Error("Réponse d'invitation inattendue.");
  }

  if (resultat.kind === "challenge") {
    const { data: challenge } = await supabase
      .from("challenges")
      .select("challenger_id")
      .eq("id", resultat.resource_id)
      .maybeSingle();
    if (challenge?.challenger_id) {
      const profils = await getPublicProfiles([userId]);
      const nom = nomAffiche(profils.get(userId));
      await notifierJoueur(challenge.challenger_id, {
        sujet: `${nom} a rejoint votre défi`,
        titre: "Invitation reçue",
        messageHtml: `<strong>${echapperHtml(nom)}</strong> a créé son compte et a reçu votre défi. Il peut maintenant l'accepter ou le refuser.`,
        url: `${(await siteOrigin())}/challenges`,
        cta: "Voir le défi",
      });
    }
  }

  return { kind: resultat.kind, resource_id: resultat.resource_id, match_id: resultat.match_id ?? null };
}

export async function refuserInvitationMatch(token: string): Promise<void> {
  const supabase = (await createClient());
  const { data, error } = await supabase.rpc("refuser_invitation_match", { p_token: token });
  if (error) throw new Error(error.message);
  const resultat = data as { ok?: boolean; erreur?: string } | null;
  if (!resultat || resultat.ok === false) {
    throw new Error(resultat?.erreur ?? "Impossible de refuser cette invitation.");
  }
}

export async function getInvitationsEnAttente(
  userId: string,
  kind: InvitationKind
): Promise<Map<string, InvitationPending>> {
  const supabase = (await createClient());
  const { data, error } = await supabase
    .from("invitations")
    .select("token, resource_id, invited_email, kind")
    .eq("created_by_id", userId)
    .eq("kind", kind)
    .eq("statut", "en_attente");
  if (error) throw error;
  return new Map(
    (data ?? []).map((inv) => [
      inv.resource_id,
      {
        token: inv.token,
        resource_id: inv.resource_id,
        invited_email: inv.invited_email,
        kind: inv.kind as InvitationKind,
      },
    ])
  );
}

export async function annulerInvitationRessource(kind: InvitationKind, resourceId: string) {
  const supabase = (await createClient());
  await supabase
    .from("invitations")
    .update({ statut: "annulee" })
    .eq("kind", kind)
    .eq("resource_id", resourceId)
    .eq("statut", "en_attente");
}

export async function insererInvitation(params: {
  kind: InvitationKind;
  resourceId: string;
  createdById: string;
  invitedEmail: string | null;
  expiresAt: string;
}): Promise<{ token: string; url: string }> {
  const supabase = (await createClient());
  const { data, error } = await supabase
    .from("invitations")
    .insert({
      kind: params.kind,
      resource_id: params.resourceId,
      created_by_id: params.createdById,
      invited_email: params.invitedEmail,
      expires_at: params.expiresAt,
    })
    .select("token")
    .single();
  if (error || !data) throw error ?? new Error("Impossible de créer l'invitation.");
  return { token: data.token, url: await urlInvitation(data.token) };
}

export async function envoyerEmailInvitationDefi(params: {
  to: string;
  challengerNom: string;
  inviteUrl: string;
  message: string | null;
  echeance: string | null;
}) {
  await sendPlayerEmail(
    params.to,
    `${params.challengerNom} vous défie sur Openranking`,
    emailTemplate(
      "Vous avez reçu un défi",
      `<strong>${echapperHtml(params.challengerNom)}</strong> vous a défié sur Openranking. Créez votre compte (gratuit) pour accepter ou refuser.${
        params.echeance ? ` Répondez avant le ${params.echeance}.` : ""
      }`,
      params.inviteUrl,
      "Voir l'invitation",
      blocMessagePersonnel(params.message, params.challengerNom)
    )
  );
}

export async function envoyerEmailInvitationMatch(params: {
  to: string;
  auteurNom: string;
  score: string;
  dateJouee: string;
  inviteUrl: string;
  message: string | null;
  echeance: string | null;
}) {
  await sendPlayerEmail(
    params.to,
    `${params.auteurNom} a enregistré un match contre vous sur Openranking`,
    emailTemplate(
      "Un match vous attend",
      `<strong>${echapperHtml(params.auteurNom)}</strong> a saisi le score d'un match joué avec vous : <strong>${echapperHtml(
        params.score
      )}</strong> le ${echapperHtml(params.dateJouee)}. Créez votre compte (gratuit) pour valider ce résultat et l'enregistrer dans le classement.${
        params.echeance ? ` Valable jusqu'au ${params.echeance}.` : ""
      }`,
      params.inviteUrl,
      "Créer un compte et valider le score",
      blocMessagePersonnel(params.message, params.auteurNom)
    )
  );
}

export async function envoyerEmailInvitationTournoi(params: {
  to: string;
  organisateurNom: string;
  tournoiNom: string;
  inviteUrl: string;
}) {
  await sendPlayerEmail(
    params.to,
    `Invitation au tournoi ${params.tournoiNom}`.trim(),
    emailTemplate(
      "Invitation à un tournoi",
      `<strong>${echapperHtml(params.organisateurNom)}</strong> vous invite à participer au tournoi <strong>${echapperHtml(
        params.tournoiNom
      )}</strong> sur Openranking. Créez votre compte (gratuit) pour rejoindre le tournoi.`,
      params.inviteUrl,
      "Voir l'invitation"
    )
  );
}
