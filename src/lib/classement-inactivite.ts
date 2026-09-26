import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { emailTemplate, sendEmail } from "@/lib/email";
import { lireDelaiSansMatchMois } from "@/lib/inactivite";
import { siteOrigin } from "@/lib/site";

type AnySupabaseClient = ReturnType<typeof createClient> | ReturnType<typeof createAdminClient>;

type JoueurSortie = { user_id: string; email: string | null };

/**
 * Préviens, une seule fois, les inscrits qui viennent de quitter le
 * classement public : 0 match validé, et ni l'inscription ni une demande de
 * défi (envoyée ou reçue) dans les `delai_sans_match_mois` derniers mois.
 * La liste vient de la RPC (même échéance que `get_classement_tennis`).
 * L'email parti, `classement_sortie_notifiee_at` est posé — un échec
 * d'envoi ne pose pas le tampon, le lendemain réessaie. Un nouveau défi ou
 * un match validé les fait revenir sans effacer ce tampon : l'email ne
 * part qu'une fois.
 *
 * `dryRun` ne pose pas le tampon et n'envoie rien : il journalise
 * `[batch:dry-run]`.
 */
export async function runSortieClassementBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ notifies: number; echecs: number }> {
  const { data, error } = await supabase.rpc("lister_joueurs_sortie_classement");
  if (error) throw error;

  const joueurs = (data ?? []) as JoueurSortie[];
  const mois = await lireDelaiSansMatchMois(supabase);
  let notifies = 0;
  let echecs = 0;

  for (const joueur of joueurs) {
    try {
      // Un match a pu être validé entre la liste et cet envoi.
      const { data: profil, error: profilError } = await supabase
        .from("sport_profiles")
        .select("nb_matchs_joues")
        .eq("user_id", joueur.user_id)
        .eq("sport", "tennis")
        .maybeSingle();
      if (profilError) throw profilError;
      if (!profil || profil.nb_matchs_joues > 0) continue;

      // Un défi a pu être envoyé ou reçu entre la liste et cet envoi.
      const seuil = new Date();
      seuil.setUTCMonth(seuil.getUTCMonth() - mois);
      const { count: defisRecents, error: defiError } = await supabase
        .from("challenges")
        .select("id", { count: "exact", head: true })
        .or(`challenger_id.eq.${joueur.user_id},opponent_id.eq.${joueur.user_id}`)
        .gt("created_at", seuil.toISOString());
      if (defiError) throw defiError;
      if ((defisRecents ?? 0) > 0) continue;

      if (dryRun) {
        console.log(
          `[batch:dry-run] notifierait ${joueur.user_id} de sa sortie du classement public`
        );
        notifies++;
        continue;
      }

      // Pas d'adresse : rien à envoyer, et rien à réessayer chaque nuit.
      if (!joueur.email) {
        const { error: stampVide } = await supabase
          .from("users")
          .update({ classement_sortie_notifiee_at: new Date().toISOString() })
          .eq("id", joueur.user_id)
          .is("classement_sortie_notifiee_at", null);
        if (stampVide) throw stampVide;
        continue;
      }

      const envoye = await sendEmail(
        joueur.email,
        "Vous n'apparaissez plus dans le classement",
        emailTemplate(
          "Vous n'apparaissez plus dans le classement",
          `Vous êtes inscrit depuis plus de ${mois} mois et aucun match n'a été validé. Aucune demande de défi vous concernant, envoyée par vous ou par un autre joueur, n'a été faite au cours de ces ${mois} mois. Vous n'apparaissez plus dans le classement public. Votre compte et votre ELO de départ restent inchangés. Une nouvelle demande de défi vous y ramène. Dès qu'un match est validé, vous y restez.`,
          `${siteOrigin()}/challenges`,
          "Jouer un match"
        )
      );
      if (!envoye) {
        echecs++;
        continue;
      }

      const { error: stampError } = await supabase
        .from("users")
        .update({ classement_sortie_notifiee_at: new Date().toISOString() })
        .eq("id", joueur.user_id)
        .is("classement_sortie_notifiee_at", null);
      if (stampError) throw stampError;
      notifies++;
    } catch (err) {
      echecs++;
      console.error(`[batch] sortie de classement échouée pour ${joueur.user_id} :`, err);
    }
  }

  return { notifies, echecs };
}
