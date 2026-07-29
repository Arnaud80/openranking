import { createClient } from "@/lib/supabase/server";
import { computeNewRatings } from "@/lib/elo";
import { awardTrophies } from "@/lib/trophies";
import { getPublicProfiles } from "@/lib/public-profiles";
import { nomAffiche } from "@/lib/format";
import { emailTemplate, getUserEmail, sendEmail } from "@/lib/email";
import { siteOrigin } from "@/lib/site";
import { scoreErreur, vainqueurScore } from "@/lib/score";

/** Délai (en heures) sans réaction avant validation automatique du score
 * (admin_settings.delai_validation_score_heures, 72h par défaut — cf.
 * migration 010_score_validation_delay.sql, qui remplace l'ancienne règle
 * par nombre de rappels) — utilisé à la fois par relancerOuValiderAuto et
 * par le texte des emails de proposition de score
 * (proposerScore/contreProposer). */
async function delaiValidationScoreHeures(supabase: ReturnType<typeof createClient>): Promise<number> {
  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "delai_validation_score_heures")
    .single();
  return (settingRow?.valeur as number) ?? 72;
}

/** Notifie l'adversaire (l'autre joueur du match) d'un évènement lié au
 * score — pattern partagé par proposerScore/contreProposer/mettreEnLitige/
 * validerScore. CTA "Voir le match" vers /challenges par défaut,
 * surchageable (ex. validerScore renvoie plutôt vers le classement). */
async function notifierAdversaire(
  destinataireId: string,
  auteurId: string,
  sujet: (nomAuteur: string) => string,
  message: (nomAuteur: string) => string,
  cta: { href: string; label: string } = { href: `${siteOrigin()}/challenges`, label: "Voir le match" }
) {
  const [profils, email] = await Promise.all([getPublicProfiles([auteurId]), getUserEmail(destinataireId)]);
  const nomAuteur = nomAffiche(profils.get(auteurId));
  await sendEmail(
    email,
    sujet(nomAuteur),
    emailTemplate(sujet(nomAuteur), message(nomAuteur), cta.href, cta.label)
  );
}

/**
 * Un joueur propose un score : l'adversaire est notifié qu'il doit valider,
 * contre-proposer ou mettre en litige. Le vainqueur est déterminé à partir
 * du score lui-même (cf. vainqueurScore, src/lib/score.ts), jamais présumé
 * être celui qui saisit — un joueur peut donc saisir sa propre défaite.
 */
export async function proposerScore(matchId: string, proposePar: string, score: string) {
  const erreur = scoreErreur(score);
  if (erreur) throw new Error(erreur);

  const supabase = createClient();
  const { data: match, error } = await supabase
    .from("matches")
    .update({
      score_propose: score,
      propose_par_id: proposePar,
      statut: "en_attente",
      nb_rappels_envoyes: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", matchId)
    .select("joueur1_id, joueur2_id")
    .single();

  if (error) throw error;

  const delaiHeures = await delaiValidationScoreHeures(supabase);
  const adversaireId = match.joueur1_id === proposePar ? match.joueur2_id : match.joueur1_id;
  const vainqueurId = vainqueurScore(score, match.joueur1_id, match.joueur2_id)!;
  const profils = await getPublicProfiles([match.joueur1_id, match.joueur2_id]);
  const vainqueurNom = nomAffiche(profils.get(vainqueurId));
  await notifierAdversaire(
    adversaireId,
    proposePar,
    (nom) => `${nom} a saisi un score`,
    () => `Score saisi : <strong>${score}</strong> — victoire de <strong>${vainqueurNom}</strong>. Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`
  );
}

/**
 * L'adversaire valide le score proposé : le match passe en "valide" et
 * le classement ELO des deux joueurs est mis à jour. Le vainqueur est
 * recalculé ici à partir de match.score_propose (jamais reçu du client) —
 * ni propose_par_id ni un vainqueur_id fourni par le formulaire ne sont une
 * source de confiance pour cette information.
 */
export async function validerScore(matchId: string) {
  const supabase = createClient();

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  const vainqueurId = vainqueurScore(match.score_propose, match.joueur1_id, match.joueur2_id);
  if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");

  const validateurId = match.joueur1_id === match.propose_par_id ? match.joueur2_id : match.joueur1_id;
  await notifierAdversaire(
    match.propose_par_id,
    validateurId,
    (nom) => `${nom} a validé le score`,
    (nom) => `<strong>${nom}</strong> a validé le score <strong>${match.score_propose}</strong>. Le classement ELO a été mis à jour.`,
    { href: `${siteOrigin()}/classement`, label: "Voir mon classement" }
  );
}

/**
 * Après 72h sans réaction de l'adversaire (délai défini dans admin_settings,
 * décompté depuis la dernière proposition/contre-proposition —
 * matches.updated_at), le score est validé automatiquement. Sinon,
 * incrémente le compteur de rappels envoyés (purement informatif désormais,
 * cf. délai ci-dessus pour la décision elle-même).
 */
export async function relancerOuValiderAuto(matchId: string) {
  const supabase = createClient();

  const delaiHeures = await delaiValidationScoreHeures(supabase);

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  const heuresEcoulees = (Date.now() - new Date(match.updated_at).getTime()) / 3_600_000;

  if (heuresEcoulees >= delaiHeures) {
    const vainqueurId = vainqueurScore(match.score_propose, match.joueur1_id, match.joueur2_id);
    if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");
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
  const erreur = scoreErreur(score);
  if (erreur) throw new Error(erreur);

  const supabase = createClient();

  // Le propose_par_id d'AVANT l'update est le destinataire de la
  // notification (celui dont le score initial est contesté).
  const { data: matchAvant, error: fetchError } = await supabase
    .from("matches")
    .select("propose_par_id, joueur1_id, joueur2_id")
    .eq("id", matchId)
    .single();
  if (fetchError || !matchAvant) throw fetchError ?? new Error("Match introuvable");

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

  const delaiHeures = await delaiValidationScoreHeures(supabase);
  const vainqueurId = vainqueurScore(score, matchAvant.joueur1_id, matchAvant.joueur2_id)!;
  const profils = await getPublicProfiles([matchAvant.joueur1_id, matchAvant.joueur2_id]);
  const vainqueurNom = nomAffiche(profils.get(vainqueurId));
  await notifierAdversaire(
    matchAvant.propose_par_id,
    proposePar,
    (nom) => `${nom} a fait une contre-proposition`,
    () => `Nouvelle contre-proposition : <strong>${score}</strong> — victoire de <strong>${vainqueurNom}</strong>. Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`
  );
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
export async function saisirScoreOrganisateur(matchId: string, score: string) {
  const erreur = scoreErreur(score);
  if (erreur) throw new Error(erreur);

  const supabase = createClient();

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  const vainqueurId = vainqueurScore(score, match.joueur1_id, match.joueur2_id);
  if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");

  const { error: scoreError } = await supabase
    .from("matches")
    .update({ score_propose: score, propose_par_id: vainqueurId })
    .eq("id", matchId);
  if (scoreError) throw scoreError;

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");

  const tournamentNom = match.tournament_id
    ? (await supabase.from("tournaments").select("nom").eq("id", match.tournament_id).single()).data?.nom
    : null;
  const profils = await getPublicProfiles([match.joueur1_id, match.joueur2_id]);
  const vainqueurNom = nomAffiche(profils.get(vainqueurId));
  const sujet = `Résultat enregistré${tournamentNom ? ` — ${tournamentNom}` : ""}`;
  const message = `L'organisateur${tournamentNom ? ` du tournoi <strong>${tournamentNom}</strong>` : ""} a déclaré : Victoire de <strong>${vainqueurNom}</strong> sur le score de <strong>${score}</strong>.`;

  await Promise.all(
    [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
      const email = await getUserEmail(joueurId);
      await sendEmail(
        email,
        sujet,
        emailTemplate("Résultat de match enregistré", message, `${siteOrigin()}/classement`, "Voir mon classement")
      );
    })
  );
}

/**
 * Un joueur met la rencontre en litige : le match est annulé et exclu
 * du calcul du classement ELO.
 */
export async function mettreEnLitige(matchId: string) {
  const supabase = createClient();

  const { data: match, error: fetchError } = await supabase
    .from("matches")
    .select("joueur1_id, joueur2_id, propose_par_id")
    .eq("id", matchId)
    .single();
  if (fetchError || !match) throw fetchError ?? new Error("Match introuvable");

  const { error } = await supabase.from("matches").update({ statut: "annule" }).eq("id", matchId);
  if (error) throw error;

  const contestataireId = match.joueur1_id === match.propose_par_id ? match.joueur2_id : match.joueur1_id;
  await notifierAdversaire(
    match.propose_par_id,
    contestataireId,
    (nom) => `${nom} a mis le match en litige`,
    (nom) => `<strong>${nom}</strong> conteste le score et a mis le match en litige. Il est annulé et exclu du classement ELO.`
  );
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
