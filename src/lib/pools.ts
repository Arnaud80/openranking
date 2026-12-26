import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { awardTrophies } from "@/lib/trophies";
import { getPublicProfiles } from "@/lib/public-profiles";
import { nomAffiche } from "@/lib/format";
import { echapperHtml, notifierJoueur } from "@/lib/email";
import { siteOrigin } from "@/lib/site";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { qualifiePhaseFinale, tiragePhaseFinale } from "@/lib/tournament-seeding";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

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
  supabase?: AnySupabaseClient,
  dryRun = false
): Promise<boolean> {
  supabase ??= await createClient();
  if (dryRun) {
    const cloturable = await pouleCloturable(poolId, supabase);
    if (!cloturable) return false;
    console.log(
      `[batch:dry-run] clôturerait la poule ${poolId} (classement final + notification des participants + trophées)`
    );
    return true;
  }

  const admin = createAdminClient();
  const { data: cloturee, error } = await admin.rpc("cloturer_poule_si_terminee", {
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
    [...destinataires].map(async (userId) =>
      notifierJoueur(userId, {
        sujet,
        titre: "Poule terminée",
        messageHtml: message,
        url: `${(await siteOrigin())}/tournaments/${pool.tournament_id}`,
        cta: "Voir le classement de la poule",
      })
    )
  );

  for (const c of classes) {
    await awardTrophies(c.user_id, admin);
  }

  // La dernière poule classée peut débloquer le tableau. Best-effort : le
  // classement de la poule est déjà écrit, un échec ici ne doit pas le
  // faire passer pour un échec de clôture. Le batch quotidien rattrape.
  try {
    await tenterPhaseFinale(pool.tournament_id, supabase, false);
  } catch (err) {
    console.error(`[poule] phase finale du tournoi ${pool.tournament_id} échouée :`, err);
  }

  return true;
}

const STATUTS_TERMINAUX = ["valide", "valide_auto", "annule"];

/**
 * Génère le tableau de phase finale si le tournoi l'a demandé et que toutes
 * les poules sont soldées (classées, ou intégralement annulées). Idempotente :
 * un tableau déjà écrit ne l'est pas une seconde fois. Moins de deux qualifiés :
 * aucun match. `dryRun` ne écrit rien et n'envoie pas d'email.
 */
export async function tenterPhaseFinale(
  tournamentId: string,
  supabase?: AnySupabaseClient,
  dryRun = false
): Promise<boolean> {
  supabase ??= await createClient();
  const { data: tournoi, error: errTournoi } = await supabase
    .from("tournaments")
    .select("nom, phase_finale, format, organisateur_id")
    .eq("id", tournamentId)
    .maybeSingle();
  if (errTournoi) throw errTournoi;
  if (!tournoi?.phase_finale || tournoi.format !== "poule") return false;

  const [{ data: pools, error: errPools }, { data: matchs, error: errMatchs }, { data: participants, error: errParticipants }] =
    await Promise.all([
      supabase.from("tournament_pools").select("id").eq("tournament_id", tournamentId),
      supabase.from("matches").select("pool_id, round, statut").eq("tournament_id", tournamentId),
      supabase
        .from("tournament_participants")
        .select("user_id, pool_id, classement_poule")
        .eq("tournament_id", tournamentId)
        .not("pool_id", "is", null),
    ]);
  if (errPools) throw errPools;
  if (errMatchs) throw errMatchs;
  if (errParticipants) throw errParticipants;

  if ((matchs ?? []).some((m) => m.round !== null)) return false;
  if (!pools || pools.length === 0) return false;

  let classementIncomplet = false;
  for (const pool of pools) {
    const matchsPoule = (matchs ?? []).filter((m) => m.pool_id === pool.id);
    const aUnClassement = (participants ?? []).some(
      (p) => p.pool_id === pool.id && p.classement_poule != null
    );
    const cloturable =
      matchsPoule.length > 0 &&
      matchsPoule.every((m) => STATUTS_TERMINAUX.includes(m.statut)) &&
      matchsPoule.some((m) => m.statut !== "annule") &&
      !aUnClassement;
    if (matchsPoule.length === 0 || matchsPoule.some((m) => !STATUTS_TERMINAUX.includes(m.statut))) {
      return false;
    }
    const aUnValide = matchsPoule.some((m) => m.statut === "valide" || m.statut === "valide_auto");
    if (aUnValide && !aUnClassement) {
      if (!(dryRun && cloturable)) return false;
      classementIncomplet = true;
    }
  }

  if (dryRun && classementIncomplet) {
    console.log(
      `[batch:dry-run] générerait la phase finale du tournoi ${tournamentId} une fois ses poules classées`
    );
    return true;
  }

  const eligibles = qualifiePhaseFinale(
    (participants ?? [])
      .filter((p) => p.pool_id && p.classement_poule != null)
      .map((p) => ({
        userId: p.user_id,
        poolId: p.pool_id as string,
        rang: p.classement_poule as number,
      }))
  );
  if (eligibles.length < 2) {
    if (dryRun) {
      console.log(`[batch:dry-run] pas de phase finale pour le tournoi ${tournamentId} (moins de 2 qualifiés)`);
    }
    return false;
  }

  const { data: elos, error: errElos } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating")
    .eq("sport", "tennis")
    .in(
      "user_id",
      eligibles.map((j) => j.userId)
    );
  if (errElos) throw errElos;
  const eloParId = new Map((elos ?? []).map((p) => [p.user_id, Number(p.elo_rating)]));
  const tirage = tiragePhaseFinale(
    eligibles.map((j) => ({
      ...j,
      elo: eloParId.get(j.userId) ?? ELO_INITIAL_PAR_DEFAUT,
    }))
  );
  if (!tirage) return false;

  if (dryRun) {
    console.log(
      `[batch:dry-run] générerait la phase finale du tournoi ${tournamentId} (${eligibles.length} qualifiés)`
    );
    return true;
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("generer_phase_finale", {
    p_tournament_id: tournamentId,
    p_bracket: tirage,
  });
  if (error) {
    if (String(error.message).includes("déjà été générée")) return false;
    throw error;
  }

  const destinataires = new Set(eligibles.map((j) => j.userId));
  if (tournoi.organisateur_id) destinataires.add(tournoi.organisateur_id);
  await Promise.all(
    [...destinataires].map(async (userId) =>
      notifierJoueur(userId, {
        sujet: `Phase finale — ${tournoi.nom ?? ""}`.trim(),
        titre: "La phase finale est lancée",
        messageHtml: `Les poules du tournoi <strong>${echapperHtml(tournoi.nom)}</strong> sont terminées. Le tableau à élimination directe des qualifiés est disponible.`,
        url: `${(await siteOrigin())}/tournaments/${tournamentId}`,
        cta: "Voir le tableau",
      })
    )
  );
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
): Promise<{ cloturees: number; echecs: number; phasesFinales: number }> {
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

  let phasesFinales = 0;
  const { data: tournoisPhase, error: errPhase } = await supabase
    .from("tournaments")
    .select("id")
    .eq("phase_finale", true)
    .eq("format", "poule");
  if (errPhase) throw errPhase;
  const idsPhase = (tournoisPhase ?? []).map((t) => t.id as string);
  if (idsPhase.length > 0) {
    const { data: deja, error: errDeja } = await supabase
      .from("matches")
      .select("tournament_id")
      .not("round", "is", null)
      .in("tournament_id", idsPhase);
    if (errDeja) throw errDeja;
    const faits = new Set((deja ?? []).map((m) => m.tournament_id as string));
    for (const tournamentId of idsPhase) {
      if (faits.has(tournamentId)) continue;
      try {
        if (await tenterPhaseFinale(tournamentId, supabase, dryRun)) phasesFinales++;
      } catch (err) {
        echecs++;
        console.error(
          `[batch] tenterPhaseFinale a échoué pour le tournoi ${tournamentId} :`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  return { cloturees, echecs, phasesFinales };
}
