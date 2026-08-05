import { createAdminClient } from "@/lib/supabase/admin";
import { autoRefuseExpiredChallenges } from "@/lib/challenges";
import { runScoreValidationBatch } from "@/lib/matches";
import { expireStaleTournamentInvites, runTournamentDrawBatch, sendTournamentMatchReminders } from "@/lib/tournaments";

/**
 * Point d'entrée unique des tâches planifiées (cf. src/app/api/cron/route.ts,
 * appelé par Vercel Cron — voir vercel.json). Toutes les opérations "métier
 * différées dans le temps" documentées jusqu'ici dans CLAUDE.md comme
 * fonctions existantes mais sans appelant (refus auto à 72h des défis,
 * rappels/validation auto des scores, génération auto du tirage des
 * tournois), plus l'expiration des invitations de tournoi périmées et le
 * rappel quotidien des matchs de tournoi à jouer (jamais implémentés du
 * tout avant ce batch), réunies ici. Un seul client service-role est créé et
 * partagé par les cinq batches : aucun n'a de session utilisateur active
 * dans ce contexte.
 *
 * Chaque batch est isolé dans son propre try/catch — une erreur dans l'un
 * (ex. un envoi d'email qui échoue de façon inattendue, un cas non prévu en
 * base) ne doit pas empêcher les autres de tourner. Le résumé renvoyé liste
 * le résultat ou l'erreur de chacun, loggé par la route et utile pour le
 * suivi (logs Vercel).
 *
 * `dryRun` (passé depuis `?dryRun=1` sur `/api/cron`) traverse les cinq
 * batches : aucune écriture réelle (statuts de défi/invitation, ELO, tirage
 * de tournoi...) ni aucun email réel — seulement des `console.log`
 * `[batch:dry-run]`/`[email:dry-run]`, visibles dans les logs Vercel. Permet
 * de tester le déclenchement en préprod comme en prod sans toucher aux
 * vraies données ni spammer de vrais utilisateurs ; la vraie exécution
 * planifiée par Vercel Cron n'a jamais ce paramètre et tourne donc toujours
 * en mode réel.
 */
export async function runAllBatches(dryRun = false) {
  const supabase = createAdminClient();

  const resultats: Record<string, { ok: true; count: number } | { ok: false; erreur: string }> = {};

  const taches: [string, () => Promise<number | { traites: number } | { generes: number }>][] = [
    ["defisExpires", () => autoRefuseExpiredChallenges(supabase, dryRun)],
    ["scoresRelanceOuValidation", () => runScoreValidationBatch(supabase, dryRun)],
    ["tirageTournois", () => runTournamentDrawBatch(supabase, dryRun)],
    ["invitationsTournoiExpirees", () => expireStaleTournamentInvites(supabase, dryRun)],
    ["rappelsMatchsTournoi", () => sendTournamentMatchReminders(supabase, dryRun)],
  ];

  for (const [nom, tache] of taches) {
    try {
      const resultat = await tache();
      const count = typeof resultat === "number" ? resultat : Object.values(resultat)[0];
      resultats[nom] = { ok: true, count };
    } catch (err) {
      resultats[nom] = { ok: false, erreur: err instanceof Error ? err.message : String(err) };
    }
  }

  return { dryRun, resultats };
}
