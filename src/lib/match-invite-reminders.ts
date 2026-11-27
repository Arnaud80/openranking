import { createAdminClient } from "@/lib/supabase/admin";
import { echapperHtml, emailTemplate, sendPlayerEmail } from "@/lib/email";
import { getPublicProfiles } from "@/lib/public-profiles";
import { formatDate, nomAffiche } from "@/lib/format";
import { urlInvitation } from "@/lib/invitations";
import { scoreInviteAffiche } from "@/lib/match-invite";

/** Un rappel par passage du cron quotidien, après les premières 24h.
 * Réutilise le lien existant : aucune prolongation du délai d'inscription.
 * Comme pour les scores des inscrits, aucun envoi pour un litige ou un
 * résultat déjà traité. Un invité sans compte ne peut pas recevoir de push.
 */
export async function runMatchInviteReminderBatch(
  supabase = createAdminClient(),
  dryRun = false
): Promise<{ traites: number; echecs: number }> {
  const now = Date.now();
  const { data: proposals, error } = await supabase
    .from("match_proposals")
    .select("id, auteur_id, invited_email, score_propose, vainqueur_est_auteur, expires_at")
    .eq("statut", "en_attente")
    .lte("created_at", new Date(now - 86_400_000).toISOString())
    .gt("expires_at", new Date(now).toISOString());
  if (error) throw error;

  let traites = 0;
  let echecs = 0;
  for (const proposal of proposals ?? []) {
    try {
      const { data: invitation, error: invitationError } = await supabase
        .from("invitations")
        .select("token")
        .eq("kind", "match")
        .eq("resource_id", proposal.id)
        .eq("invited_email", proposal.invited_email)
        .eq("statut", "en_attente")
        .gt("expires_at", new Date(now).toISOString())
        .maybeSingle();
      if (invitationError) throw invitationError;
      if (!invitation) continue;
      const profils = await getPublicProfiles([proposal.auteur_id]);
      const nom = nomAffiche(profils.get(proposal.auteur_id));
      const score = scoreInviteAffiche(proposal.score_propose, proposal.vainqueur_est_auteur);
      const sent = await sendPlayerEmail(
        proposal.invited_email,
        `Rappel : ${nom} attend votre validation`,
        emailTemplate(
          "Un score attend votre validation",
          `<strong>${echapperHtml(nom)}</strong> attend votre validation du score <strong>${echapperHtml(score)}</strong>. Créez votre compte gratuit avec l'adresse qui a reçu cette invitation pour consulter le match et valider ou contester ce résultat. L'invitation expire le ${echapperHtml(formatDate(proposal.expires_at) ?? "")}. Aucun résultat ne sera comptabilisé sans votre inscription.`,
          await urlInvitation(invitation.token),
          "Voir l'invitation"
        ),
        dryRun
      );
      if (sent) traites++;
      else echecs++;
    } catch (err) {
      echecs++;
      console.error(`[batch] rappel invitation de match ${proposal.id} :`, err);
    }
  }
  return { traites, echecs };
}
