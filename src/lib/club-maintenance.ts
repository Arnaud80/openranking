import { createAdminClient } from "@/lib/supabase/admin";
import { echapperHtml, emailTemplate, sendEmail } from "@/lib/email";
import { absoluteUrl } from "@/lib/seo";

/** Reprise des notifications non envoyées, et purge quotidienne. Aucun envoi en dry-run. */
export async function entretenirFichesClubs(dryRun=false) {
  const admin=createAdminClient();
  const limite=new Date(); limite.setUTCMonth(limite.getUTCMonth()-12);
  const {data:signalements,error}=await admin.from("club_signalements").select("id,club_id,motif").is("email_envoye_at",null).is("traite_at",null).order("created_at").limit(50);
  if(error)throw error;
  let envoyes=0;
  if(!dryRun) {
    for(const s of signalements ?? []) {
      const ok=await sendEmail("contact@openranking.fr","Signalement d’une fiche club",emailTemplate("Signalement d’une fiche club",`Signalement ${echapperHtml(s.id)}. Texte utilisateur non fiable :<br />${echapperHtml(s.motif)}`,absoluteUrl(`/clubs/${s.club_id}`),"Consulter la fiche"),false,{idempotencyKey:`club-signalement-${s.id}`});
      if(ok) {const {error:err}=await admin.from("club_signalements").update({email_envoye_at:new Date().toISOString()}).eq("id",s.id);if(err)throw err;envoyes++;}
    }
    const vieuxQuotas=new Date(Date.now()-3*86400000).toISOString().slice(0,10);
    for(const query of [admin.from("club_revisions").delete().lt("created_at",limite.toISOString()),admin.from("club_quotas").delete().lt("jour",vieuxQuotas),admin.from("club_signalements").delete().lt("traite_at",limite.toISOString())]) {
      const {error:err}=await query;if(err)throw err;
    }
  }
  return {signalementsEnAttente:signalements?.length ?? 0,notificationsEnvoyees:envoyes};
}
