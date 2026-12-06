import { entretenirFichesClubs } from "@/lib/club-maintenance";
import { createAdminClient } from "@/lib/supabase/admin";
import { runMatchInviteReminderBatch } from "@/lib/match-invite-reminders";
import { autoRefuseExpiredChallenges } from "@/lib/challenges";
import { expireStaleMatchProposals, runMatchNonJoueBatch, runScoreValidationBatch } from "@/lib/matches";
import { runPlayerRemindersBatch } from "@/lib/player-reminders";
import { expireStaleTournamentInvites, runTournamentDrawBatch, runTournoisVidesBatch, sendTournamentMatchReminders } from "@/lib/tournaments";
import { runPoolClosureBatch } from "@/lib/pools";
import { echapperHtml, emailTemplate, sendEmail } from "@/lib/email";
import { siteOrigin } from "@/lib/site";

/** Adresse de contact/RGPD publique du site (cf. /mentions-legales) —
 * destinataire du rapport d'exécution quotidien, cf. runAllBatches.
 * Hardcodée comme le lien Ko-fi du footer : publique, non secrète, pas
 * besoin de varier entre préprod/prod. */
const RAPPORT_DESTINATAIRE = "contact@openranking.fr";

/** Supabase/PostgREST errors are plain objects ({message, details, hint,
 * code}), not `Error` instances — `String(err)` on one of those collapses to
 * the useless "[object Object]" (confirmed 2026-08-05 on a real production
 * dry-run: two batches failed with exactly that, hiding the actual cause).
 * Falls back to a real `.message` when present before resorting to
 * `String()`. */
function erreurMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

/**
 * Point d'entrée unique des tâches planifiées (cf. src/app/api/cron/route.ts,
 * appelé par Vercel Cron — voir vercel.json). Toutes les opérations "métier
 * différées dans le temps" documentées jusqu'ici dans AGENTS.md comme
 * fonctions existantes mais sans appelant (refus auto à 72h des défis,
 * rappels/validation auto des scores, génération auto du tirage des
 * tournois), plus l'expiration des invitations de tournoi périmées, le
 * rappel quotidien des matchs de tournoi à jouer (jamais implémentés du
 * tout avant ce batch) et la clôture des poules terminées (filet de sécurité
 * de la clôture en temps réel, cf. runPoolClosureBatch), réunies ici. Un
 * seul client service-role est créé et partagé par les batches : aucun
 * n'a de session utilisateur active dans ce contexte. `matchsNonJoues`
 * (ajouté migration 022) relance puis annule un match né d'un défi accepté
 * mais jamais joué (score_propose toujours null) — cf. AGENTS.md.
 *
 * Chaque batch est isolé dans son propre try/catch — une erreur dans l'un
 * (ex. un envoi d'email qui échoue de façon inattendue, un cas non prévu en
 * base) ne doit pas empêcher les autres de tourner. Le résumé renvoyé liste
 * le résultat (le détail complet renvoyé par la fonction — `count`,
 * `traites`/`echecs`, `generes`... selon le batch, pas juste un nombre
 * unique, cf. `runScoreValidationBatch` qui distingue les deux) ou l'erreur
 * de chacun, loggé par la route et utile pour le suivi (logs Vercel). Ce
 * try/catch par batch protège contre une fonction qui échoue entièrement ;
 * il ne remplace pas l'isolement par ligne à l'intérieur d'un même batch
 * (ex. un seul match au score illisible ne doit pas non plus faire échouer
 * tous les autres matchs du même batch, cf. `runScoreValidationBatch`).
 *
 * `dryRun` (passé depuis `?dryRun=1` sur `/api/cron`) traverse tous les
 * batches : aucune écriture réelle (statuts de défi/invitation, ELO, tirage
 * de tournoi...) ni aucun email réel — seulement des `console.log`
 * `[batch:dry-run]`/`[email:dry-run]`, visibles dans les logs Vercel. Permet
 * de tester le déclenchement en préprod comme en prod sans toucher aux
 * vraies données ni spammer de vrais utilisateurs ; la vraie exécution
 * planifiée par Vercel Cron n'a jamais ce paramètre et tourne donc toujours
 * en mode réel.
 *
 * En mode réel (`dryRun` false — le seul cas où Vercel Cron appelle
 * effectivement cette fonction), un rapport récapitulatif est envoyé à
 * `contact@openranking.fr` une fois tous les batches terminés, quel que soit
 * leur résultat (succès et échecs). Jamais envoyé en dry-run — pas la peine
 * de notifier pour un passage qui n'a rien fait de réel, et ça garderait le
 * dry-run non-intrusif comme prévu (cf. plus haut).
 */
export async function runAllBatches(dryRun = false) {
  const supabase = createAdminClient();

  const resultats: Record<string, { ok: true; [detail: string]: unknown } | { ok: false; erreur: string }> = {};

  const taches: [
    string,
    () => Promise<number | Record<string, number | string>>
  ][] = [
    ["fichesClubs", () => entretenirFichesClubs(dryRun)],
    ["defisExpires", () => autoRefuseExpiredChallenges(supabase, dryRun)],
    ["scoresRelanceOuValidation", () => runScoreValidationBatch(supabase, dryRun)],
    ["matchsNonJoues", () => runMatchNonJoueBatch(supabase, dryRun)],
    ["tirageTournois", () => runTournamentDrawBatch(supabase, dryRun)],
    ["invitationsTournoiExpirees", () => expireStaleTournamentInvites(supabase, dryRun)],
    ["rappelsMatchsTournoi", () => sendTournamentMatchReminders(supabase, dryRun)],
    ["clotureDePoules", () => runPoolClosureBatch(supabase, dryRun)],
    ["invitationsMatchExpirees", () => expireStaleMatchProposals(supabase, dryRun)],
    ["rappelsInvitationsMatch", () => runMatchInviteReminderBatch(supabase, dryRun)],
    ["relancesJoueurs", () => runPlayerRemindersBatch(supabase, dryRun)],
    ["inscriptionsVeille", async () => {
      const { data, error } = await supabase.rpc("inscriptions_veille");
      if (error) throw error;
      if (!data?.[0]) throw new Error("Comptage des inscriptions indisponible");
      return { jour: data[0].jour, inscriptions: Number(data[0].inscriptions) };
    }],
    ["tournoisVides", () => runTournoisVidesBatch(supabase, dryRun)],
  ];

  for (const [nom, tache] of taches) {
    try {
      const resultat = await tache();
      resultats[nom] = { ok: true, ...(typeof resultat === "number" ? { count: resultat } : resultat) };
    } catch (err) {
      console.error(`[batch] ${nom} a échoué :`, err);
      resultats[nom] = { ok: false, erreur: erreurMessage(err) };
    }
  }

  if (!dryRun) {
    await envoyerRapportExecution(resultats);
  }

  return { dryRun, resultats };
}

/** Rapport récapitulatif envoyé après une exécution réelle (cf. runAllBatches
 * ci-dessus) — une ligne par batch, succès (détail des compteurs) ou échec
 * (message d'erreur, cf. erreurMessage) ; jamais en dry-run. */
async function envoyerRapportExecution(
  resultats: Record<string, { ok: true; [detail: string]: unknown } | { ok: false; erreur: string }>
) {
  const lignes = Object.entries(resultats).map(([nom, resultat]) => {
    if (resultat.ok) {
      const { ok: _ok, ...details } = resultat;
      const detailTexte = Object.entries(details)
        .map(([cle, valeur]) => `${echapperHtml(cle)}: ${echapperHtml(String(valeur))}`)
        .join(", ");
      return `<li>✅ <strong>${echapperHtml(nom)}</strong> — ${detailTexte}</li>`;
    }
    return `<li>❌ <strong>${echapperHtml(nom)}</strong> — ${echapperHtml(resultat.erreur)}</li>`;
  });

  const dateExecution = new Date().toISOString();
  await sendEmail(
    RAPPORT_DESTINATAIRE,
    `Rapport d'exécution du batch planifié — ${dateExecution.slice(0, 10)}`,
    emailTemplate(
      "Rapport d'exécution du batch planifié",
      `Exécution du ${dateExecution} :<ul>${lignes.join("")}</ul>`,
      (await siteOrigin()),
      "Voir Openranking"
    )
  );
}
