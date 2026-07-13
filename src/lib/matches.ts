import { createClient } from "@/lib/supabase/server";
import { computeNewRatings } from "@/lib/elo";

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
 * Un joueur met la rencontre en litige : le match est annulé et exclu
 * du calcul du classement ELO.
 */
export async function mettreEnLitige(matchId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("matches").update({ statut: "litige" }).eq("id", matchId);
  if (error) throw error;

  await supabase.from("matches").update({ statut: "annule" }).eq("id", matchId);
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

  await supabase
    .from("sport_profiles")
    .update({
      elo_rating: result.newRatingA,
      nb_matchs_joues: profil1.nb_matchs_joues + 1,
    })
    .eq("id", profil1.id);

  await supabase
    .from("sport_profiles")
    .update({
      elo_rating: result.newRatingB,
      nb_matchs_joues: profil2.nb_matchs_joues + 1,
    })
    .eq("id", profil2.id);

  await supabase.from("elo_history").insert([
    { sport_profile_id: profil1.id, elo_rating: result.newRatingA, match_id: matchId },
    { sport_profile_id: profil2.id, elo_rating: result.newRatingB, match_id: matchId },
  ]);

  await supabase.from("matches").update({ statut: statutFinal }).eq("id", matchId);
}
