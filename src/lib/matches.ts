import { createClient } from "@/lib/supabase/server";
import { computeNewRatings } from "@/lib/elo";
import { awardTrophies } from "@/lib/trophies";

/**
 * Un joueur propose un score. L'adversaire est notifié (notification à
 * implémenter en itération suivante — e-mail/push).
 */
export async function proposerScore(matchId: string, proposePar: string, score: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("matches")
    .update({
      score_propose: score,
      propose_par_id: proposePar,
      statut: "en_attente",
      nb_rappels_envoyes: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", matchId);

  if (error) throw error;
}

/**
 * L'adversaire valide le score proposé : le match passe en "valide" et
 * le classement ELO des deux joueurs est mis à jour.
 */
export async function validerScore(matchId: string, vainqueurId: string) {
  const supabase = createClient();

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");
}

/**
 * Après N rappels sans réaction de l'adversaire, le score est validé
 * automatiquement (N défini dans admin_settings, 3 par défaut).
 */
export async function relancerOuValiderAuto(matchId: string, vainqueurId: string) {
  const supabase = createClient();

  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "nb_rappels_avant_validation_auto")
    .single();
  const seuil = (settingRow?.valeur as number) ?? 3;

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  if (match.nb_rappels_envoyes + 1 >= seuil) {
    await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide_auto");
  } else {
    await supabase
      .from("matches")
      .update({ nb_rappels_envoyes: match.nb_rappels_envoyes + 1 })
      .eq("id", matchId);
  }
}

/**
 * L'adversaire conteste : il doit soumettre sa propre contre-proposition,
 * qui devra à son tour être validée par le premier joueur.
 */
export async function contreProposer(matchId: string, proposePar: string, score: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("matches")
    .update({
      score_propose: score,
      propose_par_id: proposePar,
      statut: "contre_proposition",
      nb_rappels_envoyes: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", matchId);

  if (error) throw error;
}

/**
 * L'organisateur saisit et valide directement le score d'un match de son
 * tournoi — aucune confirmation des joueurs n'est requise, contrairement au
 * parcours propose/valide standard (autorité de l'organisateur sur le
 * résultat de son propre tournoi). Réutilise applyEloAndClose telle quelle ;
 * la RLS sur matches et apply_elo_update autorisent désormais l'organisateur
 * du tournoi en plus des deux joueurs (cf. migration
 * 009_organizer_score_entry.sql).
 */
export async function saisirScoreOrganisateur(matchId: string, score: string, vainqueurId: string) {
  const supabase = createClient();

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  const { error: scoreError } = await supabase
    .from("matches")
    .update({ score_propose: score, propose_par_id: vainqueurId })
    .eq("id", matchId);
  if (scoreError) throw scoreError;

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");
}

/**
 * Un joueur met la rencontre en litige : le match est annulé et exclu
 * du calcul du classement ELO.
 */
export async function mettreEnLitige(matchId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("matches").update({ statut: "annule" }).eq("id", matchId);
  if (error) throw error;
}

async function applyEloAndClose(
  matchId: string,
  joueur1Id: string,
  joueur2Id: string,
  vainqueurId: string,
  statutFinal: "valide" | "valide_auto"
) {
  const supabase = createClient();

  const { data: profil1 } = await supabase
    .from("sport_profiles")
    .select("*")
    .eq("user_id", joueur1Id)
    .eq("sport", "tennis")
    .single();
  const { data: profil2 } = await supabase
    .from("sport_profiles")
    .select("*")
    .eq("user_id", joueur2Id)
    .eq("sport", "tennis")
    .single();

  if (!profil1 || !profil2) throw new Error("Profils sportifs introuvables");

  const scoreJoueur1 = vainqueurId === joueur1Id ? 1 : 0;

  const result = computeNewRatings(
    profil1.elo_rating,
    profil2.elo_rating,
    scoreJoueur1,
    profil1.nb_matchs_joues,
    profil2.nb_matchs_joues
  );

  // apply_elo_update() est une fonction security definer : la session active
  // n'est que celle d'un des deux joueurs, mais les deux profils sportifs
  // doivent être mis à jour (cf. supabase/schema.sql).
  const { error: rpcError1 } = await supabase.rpc("apply_elo_update", {
    p_match_id: matchId,
    p_sport_profile_id: profil1.id,
    p_new_elo: result.newRatingA,
    p_nb_matchs_joues: profil1.nb_matchs_joues + 1,
  });
  if (rpcError1) throw rpcError1;

  const { error: rpcError2 } = await supabase.rpc("apply_elo_update", {
    p_match_id: matchId,
    p_sport_profile_id: profil2.id,
    p_new_elo: result.newRatingB,
    p_nb_matchs_joues: profil2.nb_matchs_joues + 1,
  });
  if (rpcError2) throw rpcError2;

  await supabase.from("matches").update({ statut: statutFinal, vainqueur_id: vainqueurId }).eq("id", matchId);

  // Si ce match appartient à un tableau à élimination directe (round non
  // nul), fait apparaître le match du tour suivant dès que ses deux
  // occupants sont connus (cf. advance_tournament_bracket, security definer,
  // supabase/schema.sql) — pas d'action requise de l'organisateur.
  const { data: matchTermine } = await supabase
    .from("matches")
    .select("tournament_id, round")
    .eq("id", matchId)
    .single();
  if (matchTermine?.tournament_id && matchTermine.round !== null) {
    await supabase.rpc("advance_tournament_bracket", { p_match_id: matchId });
  }

  await awardTrophies(joueur1Id);
  await awardTrophies(joueur2Id);
}
