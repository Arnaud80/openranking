import { createAdminClient } from "@/lib/supabase/admin";
import { notifierJoueur } from "@/lib/email";
import { prochaineRelance, type EtatRelance, type RelanceDue } from "@/lib/reminder-schedule";
import { siteOrigin } from "@/lib/site";

type Client = ReturnType<typeof createAdminClient>;
type Reservation = { id: string; lease_token: string; email_done: boolean; push_done: boolean };

export function contenuRelance(relance: RelanceDue) {
  if (relance.kind === "final") return {
    sujet: "La porte reste ouverte sur Openranking",
    message: "Nous arrêtons de vous relancer, mais la porte reste ouverte ! Vous êtes le bienvenu quand vous le souhaitez. Il vous suffira de jouer votre premier match et d’en faire valider le score pour rejoindre le classement Openranking.",
  };
  if (relance.kind === "monthly") return {
    sujet: "Envie de rejouer un match ?",
    message: "Cela fait au moins 30 jours que vous n’avez pas joué de match sur Openranking. Retrouvez les joueurs autour de vous et lancez un défi quand vous le souhaitez. Votre place au classement reste conservée.",
  };
  const messages = [
    ["Votre premier match vous attend", "Bienvenue sur Openranking ! Trouvez un adversaire autour de vous et lancez votre premier défi."],
    ["Rejoignez le classement avec un premier match", "Un premier match validé suffit pour apparaître dans le classement. Envie de trouver votre prochain adversaire ?"],
    ["Un défi pour commencer ?", "Des joueurs vous attendent sur Openranking. Lancez un défi pour préparer votre premier match et rejoindre le classement."],
    ["Encore le temps de jouer votre premier match", "Nous arrêterons bientôt les relances si vous ne jouez pas de premier match. Vous pouvez lancer un défi dès maintenant, à votre rythme."],
    ["Envie de rejoindre le classement ?", "Les relances vont bientôt se terminer. Un premier match validé vous permettra de rejoindre le classement Openranking."],
    ["Un dernier encouragement avant de vous laisser jouer", "Nous allons bientôt arrêter de vous relancer. La porte reste ouverte : trouvez un adversaire et jouez votre premier match quand vous le souhaitez."],
  ];
  const [sujet, message] = messages[relance.step - 1];
  return { sujet, message };
}

/** Un échec joueur reste isolé. En simulation : aucun RPC d'écriture/envoi. */
export async function runPlayerRemindersBatch(client: Client = createAdminClient(), dryRun = false) {
  const stats = { premiersMatchs: 0, finsCampagne: 0, rappelsMensuels: 0, emails: 0, push: 0, canauxIgnores: 0, suspendus: 0, echecs: 0 };
  const now = new Date();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.rpc("lister_etats_relances", { p_offset: offset, p_limit: 500 });
    if (error) throw error;
    const etats = (data ?? []) as EtatRelance[];
    for (const etat of etats) {
      try {
        if (etat.paused_at) { stats.suspendus++; continue; }
        const due = prochaineRelance(etat, now);
        if (!due) continue;
        if (dryRun) {
          console.log(`[batch:dry-run] relance ${due.kind} étape ${due.step} pour ${etat.user_id}`);
        } else {
          const { data: lignes, error: claimError } = await client.rpc("reserver_relance", { p_user_id: etat.user_id, p_key: due.key, p_kind: due.kind });
          if (claimError) throw claimError;
          const reservation = lignes?.[0] as Reservation | undefined;
          if (!reservation) continue;
          const contenu = contenuRelance(due);
          const resultat = await notifierJoueur(etat.user_id, {
            sujet: contenu.sujet, titre: contenu.sujet, messageHtml: contenu.message,
            url: `${await siteOrigin()}/challenges/new`, cta: "Trouver un adversaire",
          }, false, {
            email: !reservation.email_done, push: !reservation.push_done,
            idempotencyKey: `relance-${reservation.id}`,
          });
          stats.emails += Number(resultat.emailOk);
          stats.push += resultat.push.envoyes;
          stats.canauxIgnores += Number(resultat.emailIgnore && !reservation.email_done) + Number(resultat.pushIgnore && !reservation.push_done);
          const emailDone = resultat.emailOk || resultat.emailIgnore;
          const pushDone = resultat.pushIgnore || resultat.push.echecs === 0;
          const { error: finishError } = await client.rpc("terminer_relance", {
            p_id: reservation.id, p_token: reservation.lease_token,
            p_email: emailDone, p_push: pushDone, p_step: due.step,
          });
          if (finishError) throw finishError;
          if (!emailDone || !pushDone) { stats.echecs++; continue; }
        }
        if (due.kind === "first") stats.premiersMatchs++;
        else if (due.kind === "final") stats.finsCampagne++;
        else stats.rappelsMensuels++;
      } catch (error) {
        stats.echecs++;
        console.error(`[batch] relance échouée pour ${etat.user_id}`, error);
      }
    }
    if (etats.length < 500) break;
  }
  return stats;
}
