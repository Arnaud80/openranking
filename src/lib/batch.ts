import { createAdminClient } from "@/lib/supabase/admin";
import { autoRefuseExpiredChallenges } from "@/lib/challenges";
import { runScoreValidationBatch } from "@/lib/matches";
import { expireStaleTournamentInvites, runTournamentDrawBatch, sendTournamentMatchReminders } from "@/lib/tournaments";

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
 * le résultat (le détail complet renvoyé par la fonction — `count`,
 * `traites`/`echecs`, `generes`... selon le batch, pas juste un nombre
 * unique, cf. `runScoreValidationBatch` qui distingue les deux) ou l'erreur
 * de chacun, loggé par la route et utile pour le suivi (logs Vercel). Ce
 * try/catch par batch protège contre une fonction qui échoue entièrement ;
 * il ne remplace pas l'isolement par ligne à l'intérieur d'un même batch
 * (ex. un seul match au score illisible ne doit pas non plus faire échouer
 * tous les autres matchs du même batch, cf. `runScoreValidationBatch`).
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

  const resultats: Record<string, { ok: true; [detail: string]: unknown } | { ok: false; erreur: string }> = {};

  const taches: [
    string,
    () => Promise<number | { traites: number; echecs: number } | { generes: number }>
  ][] = [
    ["defisExpires", () => autoRefuseExpiredChallenges(supabase, dryRun)],
    ["scoresRelanceOuValidation", () => runScoreValidationBatch(supabase, dryRun)],
    ["tirageTournois", () => runTournamentDrawBatch(supabase, dryRun)],
    ["invitationsTournoiExpirees", () => expireStaleTournamentInvites(supabase, dryRun)],
    ["rappelsMatchsTournoi", () => sendTournamentMatchReminders(supabase, dryRun)],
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

  return { dryRun, resultats };
}
