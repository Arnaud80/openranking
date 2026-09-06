import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { awardTrophies } from "@/lib/trophies";
import { getPublicProfiles } from "@/lib/public-profiles";
import { nomAffiche } from "@/lib/format";
import { echapperHtml, emailTemplate, getUserEmail, sendEmail } from "@/lib/email";
import { siteOrigin } from "@/lib/site";

type AnySupabaseClient = ReturnType<typeof createClient> | ReturnType<typeof createAdminClient>;

/** La poule est-elle éligible à la clôture ? Lecture seule, utilisée par le
 * mode dry-run (la RPC, elle, écrit) : pas encore classée, au moins un match,
 * aucun match non terminal, au moins un match réellement validé — mêmes
 * conditions que cloturer_poule_si_terminee côté SQL. */
async function pouleCloturable(poolId: string, supabase: AnySupabaseClient): Promise<boolean> {
  const { count: dejaClassee } = await supabase
    .from("tournament_participants")
    .select("user_id", { count: "exact", head: true })
    .eq("pool_id", poolId)
    .not("classement_poule", "is", null);
  if ((dejaClassee ?? 0) > 0) return false;

  const { data: matchs } = await supabase.from("matches").select("statut").eq("pool_id", poolId);
  if (!matchs || matchs.length === 0) return false;
  const terminal = (s: string) => ["valide", "valide_auto", "annule"].includes(s);
  return matchs.every((m) => terminal(m.statut)) && matchs.some((m) => m.statut !== "annule");
}

/**
 * Clôture la poule si tous ses matchs sont terminés : la RPC security definer
 * cloturer_poule_si_terminee (migration 020) vérifie l'état et calcule le
 * classement final CÔTÉ SQL (rien n'est fourni par le client — victoires,
 * puis confrontation directe à deux, puis différence de sets/jeux), l'écrit
 * dans tournament_participants.classement_poule, puis renvoie true uniquement
 * si la poule vient d'être clôturée par cet appel (false : déjà clôturée,
 * matchs restants...). Dans ce cas seulement, chaque participant (et
 * l'organisateur s'il n'en fait pas partie) reçoit le classement final par
 * email — même convention de notification que toute autre action de statut
 * dans challenges.ts/matches.ts/tournaments.ts — et les trophées de chaque
 * participant sont recalculés (check_and_award_trophies compte les
 * catégories 'victoire_poule' et 'podium_poule' depuis classement_poule ;
 * applyEloAndClose ne recalcule que les deux joueurs du dernier match, or le
 * vainqueur de la poule peut être un troisième joueur).
 *
 * Appelée en best-effort (try/catch côté appelant) par applyEloAndClose et
 * mettreEnLitige (matches.ts), unregisterSelf (tournaments.ts), et balayée
 * par le batch quotidien (runPoolClosureBatch ci-dessous) en filet de
 * sécurité. `supabase`/`dryRun` : mêmes paramètres injectables que les autres
 * fonctions du graphe batch — en dry-run, la RPC n'est pas appelée (elle
 * écrirait), l'éligibilité est vérifiée en lecture seule et les
 * emails/trophées sont simulés.
 */
export async function cloturerPouleSiTerminee(
  poolId: string,
  supabase: AnySupabaseClient = createClient(),
  dryRun = false
): Promise<boolean> {
  if (dryRun) {
    const cloturable = await pouleCloturable(poolId, supabase);
    if (!cloturable) return false;
    console.log(
      `[batch:dry-run] clôturerait la poule ${poolId} (classement final + notification des participants + trophées)`
    );
    return true;
  }

  const { data: cloturee, error } = await supabase.rpc("cloturer_poule_si_terminee", {
    p_pool_id: poolId,
  });
  if (error) throw error;
  if (!cloturee) return false;

  const { data: pool } = await supabase
    .from("tournament_pools")
    .select("nom, tournament_id")
    .eq("id", poolId)
    .single();
  if (!pool) return true; // clôturée, mais plus rien à notifier

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("nom, organisateur_id")
    .eq("id", pool.tournament_id)
    .single();

  const { data: classement } = await supabase
    .from("tournament_participants")
    .select("user_id, classement_poule")
    .eq("pool_id", poolId)
    .not("classement_poule", "is", null)
    .order("classement_poule", { ascending: true });
  const classes = classement ?? [];
  if (classes.length === 0) return true;

  const profils = await getPublicProfiles(classes.map((c) => c.user_id));
  const vainqueurNom = echapperHtml(nomAffiche(profils.get(classes[0].user_id)));
  const lignesClassement = classes
    .map((c) => `<li>${echapperHtml(nomAffiche(profils.get(c.user_id)))}</li>`)
    .join("");
  const sujet = `Poule terminée — ${tournoi?.nom ?? ""}`.trim();
  const message =
    `Tous les matchs de la poule <strong>${echapperHtml(pool.nom)}</strong>` +
    `${tournoi ? ` du tournoi <strong>${echapperHtml(tournoi.nom)}</strong>` : ""} ont été joués. ` +
    `🏆 Vainqueur : <strong>${vainqueurNom}</strong>.<br />Classement final :<ol>${lignesClassement}</ol>`;

  // L'organisateur est notifié aussi, sauf s'il est déjà participant de la
  // poule (jamais deux emails à la même personne).
  const destinataires = new Set(classes.map((c) => c.user_id));
  if (tournoi?.organisateur_id) destinataires.add(tournoi.organisateur_id);

  await Promise.all(
    [...destinataires].map(async (userId) => {
      const email = await getUserEmail(userId);
      await sendEmail(
        email,
        sujet,
        emailTemplate(
          "Poule terminée",
          message,
          `${siteOrigin()}/tournaments/${pool.tournament_id}`,
          "Voir le classement de la poule"
        )
      );
    })
  );

  for (const c of classes) {
    await awardTrophies(c.user_id, supabase);
  }

  return true;
}

/**
 * Balaie les poules pas encore classées et applique cloturerPouleSiTerminee à
 * chacune — filet de sécurité quotidien (src/lib/batch.ts) : la clôture en
 * temps réel (applyEloAndClose/mettreEnLitige) peut échouer après que le
 * match, lui, a déjà été validé (best-effort), et les poules terminées via un
 * chemin non instrumenté (ex. matchs annulés en cascade) seraient sinon
 * bloquées en "en cours" pour toujours. Une poule encore en cours renvoie
 * simplement false côté RPC, sans effet. Chaque poule est traitée dans son
 * propre try/catch, même isolement par ligne que runScoreValidationBatch.
 * `dryRun` : cf. cloturerPouleSiTerminee.
 */
export async function runPoolClosureBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ cloturees: number; echecs: number }> {
  const { data: rows, error } = await supabase
    .from("tournament_participants")
    .select("pool_id")
    .not("pool_id", "is", null)
    .is("classement_poule", null)
    .neq("statut", "retire");
  if (error) throw error;

  const poolIds = [...new Set((rows ?? []).map((r) => r.pool_id as string))];
  let cloturees = 0;
  let echecs = 0;
  for (const poolId of poolIds) {
    try {
      if (await cloturerPouleSiTerminee(poolId, supabase, dryRun)) cloturees++;
    } catch (err) {
      echecs++;
      console.error(
        `[batch] cloturerPouleSiTerminee a échoué pour la poule ${poolId} :`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { cloturees, echecs };
}
