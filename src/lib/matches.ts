import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeNewRatings } from "@/lib/elo";
import { awardTrophies } from "@/lib/trophies";
import { cloturerPouleSiTerminee } from "@/lib/pools";
import { getPublicProfiles, type PublicProfile } from "@/lib/public-profiles";
import { formatDate, nomAffiche } from "@/lib/format";
import { blocMessagePersonnel, echapperHtml, emailTemplate, findUserByEmail, notifierJoueur, sendPlayerEmail } from "@/lib/email";
import { siteOrigin } from "@/lib/site";
import {
  FORMAT_JEU_PAR_DEFAUT,
  canoniserScore,
  scoreCompteTroisSets,
  scoreDuPointDeVue,
  scoreErreur,
  scoreErreurAbandon,
  vainqueurAbandon,
  vainqueurScore,
  type FormatJeu,
} from "@/lib/score";
import { getActiveChallengeMatchesInfo } from "@/lib/challenges";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { raisonProfilIncomplet } from "@/lib/profil-complet";
import { dateJoueeErreur } from "@/lib/match-date";
import { normaliserMessageScore } from "@/lib/score-message";
import { emailInviteErreur, normaliserEmailInvite } from "@/lib/invite-email";
import {
  annulerInvitationRessource,
  envoyerEmailInvitationMatch,
  insererInvitation,
} from "@/lib/invitations";
import {
  estFormatJeu,
  idInviteOuAuteur,
  normaliserScoreInvite,
  scoreInviteAffiche,
} from "@/lib/match-invite";
import { raisonRefusAnnulationDefiAccepte } from "@/lib/annuler-defi-accepte";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function versJoueurCompatibilite(profil: PublicProfile | undefined) {
  return { sexe: profil?.sexe ?? null, preferenceMixite: profil?.preference_mixite ?? "peu_importe" };
}

/** Délai (en heures) sans réaction avant validation automatique du score
 * (admin_settings.delai_validation_score_heures, 72h par défaut — cf.
 * migration 010_score_validation_delay.sql, qui remplace l'ancienne règle
 * par nombre de rappels) — utilisé à la fois par relancerOuValiderAuto et
 * par le texte des emails de proposition de score
 * (proposerScore/contreProposer). */
async function delaiValidationScoreHeures(supabase: AnySupabaseClient): Promise<number> {
  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "delai_validation_score_heures")
    .single();
  return (settingRow?.valeur as number) ?? 72;
}

/** Format déjà enregistré sur le match s'il y en a un (défi, match déclaré,
 * ou exception de 3e set sur un tournoi), sinon celui du tournoi, sinon le
 * format par défaut. La validation et la validation automatique passent par
 * ici : un `10-8` stocké avec l'exception ne doit pas être relu comme un set
 * classique. */
async function formatJeuDuMatch(
  supabase: AnySupabaseClient,
  tournamentId: string | null,
  matchFormatJeu: FormatJeu | null = null
): Promise<FormatJeu> {
  if (matchFormatJeu && !tournamentId) return matchFormatJeu;
  if (!tournamentId) return FORMAT_JEU_PAR_DEFAUT;
  if (matchFormatJeu) return matchFormatJeu;
  return formatDuTournoi(supabase, tournamentId);
}

async function formatDuTournoi(supabase: AnySupabaseClient, tournamentId: string): Promise<FormatJeu> {
  const { data } = await supabase.from("tournaments").select("format_jeu").eq("id", tournamentId).single();
  return (data?.format_jeu as FormatJeu | undefined) ?? FORMAT_JEU_PAR_DEFAUT;
}

/** Format utilisé pour valider une saisie. Hors tournoi, c'est le format
 * choisi (ou déjà figé). Sur un tournoi classique, la case « 3e set en super
 * tie-break » bascule uniquement cette saisie. */
async function formatPourSaisie(
  supabase: AnySupabaseClient,
  tournamentId: string | null,
  formatHorsTournoi: FormatJeu | null,
  exceptionSuperTieBreak: boolean
): Promise<FormatJeu> {
  if (!tournamentId) return formatHorsTournoi ?? FORMAT_JEU_PAR_DEFAUT;
  const formatTournoi = await formatDuTournoi(supabase, tournamentId);
  if (!exceptionSuperTieBreak) return formatTournoi;
  if (formatTournoi !== FORMAT_JEU_PAR_DEFAUT) {
    throw new Error("Ce tournoi est déjà en super tie-break.");
  }
  return "deux_sets_gagnants_super_tie_break";
}

/** Valeur écrite dans `matches.format_jeu` pour un match de tournoi : le
 * super tie-break seulement quand le score a un 3e set et que la case est
 * cochée. Sinon null, le match hérite du tournoi. */
function formatStockeTournoi(exceptionSuperTieBreak: boolean, score: string, abandon: boolean): FormatJeu | null {
  if (!exceptionSuperTieBreak || abandon || !scoreCompteTroisSets(score)) return null;
  return "deux_sets_gagnants_super_tie_break";
}

function phraseSuperTieBreak(actif: boolean): string {
  return actif ? " Le 3e set a été joué en super tie-break, d'un commun accord." : "";
}

/** Notifie l'adversaire (l'autre joueur du match) d'un évènement lié au
 * score — pattern partagé par proposerScore/contreProposer/mettreEnLitige/
 * validerScore. CTA "Voir le match" vers /challenges par défaut,
 * surchageable (ex. validerScore renvoie plutôt vers le classement).
 * `repondreAuteur` pose le Reply-To sur l'email de connexion de l'auteur :
 * réservé aux matchs de tournoi (les deux joueurs ont un compte). */
async function notifierAdversaire(
  destinataireId: string,
  auteurId: string,
  sujet: (nomAuteur: string) => string,
  message: (nomAuteur: string) => string,
  cta?: { href: string; label: string },
  dryRun = false,
  extraHtml = "",
  repondreAuteur = false
) {
  const lien = cta ?? { href: `${await siteOrigin()}/challenges`, label: "Voir le match" };
  const profils = await getPublicProfiles([auteurId]);
  const nomAuteur = nomAffiche(profils.get(auteurId));
  // Sujet en texte brut (nom non échappé) ; corps en HTML (nom échappé, faille
  // H6). Le titre passé à emailTemplate est rééchappé par emailTemplate lui-même.
  await notifierJoueur(
    destinataireId,
    {
      sujet: sujet(nomAuteur),
      titre: sujet(nomAuteur),
      messageHtml: message(echapperHtml(nomAuteur)),
      url: lien.href,
      cta: lien.label,
      apresCtaHtml: extraHtml,
      ...(repondreAuteur ? { reponseA: { userId: auteurId, nom: nomAuteur } } : {}),
    },
    dryRun
  );
}

/** Nom du joueur d'en face, pour un mail envoyé aux deux participants :
 * le sujet reste en texte brut, le corps en HTML. */
function identitePartenaire(
  profils: Map<string, PublicProfile>,
  joueurId: string,
  joueur1Id: string,
  joueur2Id: string
): { nom: string; nomHtml: string } {
  const autreId = joueurId === joueur1Id ? joueur2Id : joueur1Id;
  const nom = nomAffiche(profils.get(autreId));
  return { nom, nomHtml: echapperHtml(nom) };
}

/**
 * Enregistre un match "non planifié" : deux joueurs qui ont joué sans passer
 * par un défi (ni par un tournoi) — ex. une rencontre décidée de vive voix au
 * club — peuvent tout de même faire compter le résultat dans le classement
 * ELO. Crée une ligne `matches` nue (`challenge_id` et `tournament_id` tous
 * deux `null`, `score_propose` encore null). Depuis le 2026-09-22,
 * `/challenges/new-match` enchaîne cet insert avec `proposerScore` dans la
 * même action : format, vainqueur, score, date et message sont saisis sur le
 * même écran que le choix de l'adversaire, inscrit ou invité par email.
 * Cette fonction reste sans score — `declarerMatchInvite` s'en sert aussi
 * quand l'email appartient déjà à un compte, juste avant `proposerScore`.
 * Une ligne laissée sans score (échec après l'insert, ou match antérieur)
 * apparaît encore dans « Mes matchs à jouer », qui réutilise `ScoreEntryForm`.
 *
 * L'INSERT lui-même ne nécessite aucun changement de schéma/RLS : la policy
 * "Les deux joueurs d'un match peuvent le créer" (`auth.uid() = joueur1_id or
 * joueur2_id`) l'autorisait déjà — jusqu'ici seul `acceptChallenge` (et la
 * RPC `generate_tournament_matches`) l'utilisaient en pratique. Ce qui
 * manquait, c'est un point d'entrée applicatif qui applique les mêmes
 * garde-fous qu'un défi normal avant l'écriture : joueur valide (compte non
 * supprimé), compatibilité de mixité (`verifierCompatibiliteDefi`, même
 * révérifiée qu'à l'envoi/l'acceptation d'un défi), et pas de second match
 * actif déjà en cours avec la même personne. Le plafond de "3 matchs en
 * attente de résultat" (`getActiveChallengeMatchesInfo`, désormais élargi aux
 * matchs sans tournoi plutôt qu'aux seuls matchs de défi — cf. son
 * commentaire dans challenges.ts) est aussi revérifié ici pour les deux
 * joueurs, même logique qu'`acceptChallenge`.
 */
export async function declarerMatchNonPlanifie(auteurId: string, adversaireId: string) {
  if (!UUID_RE.test(adversaireId)) {
    throw new Error("Adversaire invalide.");
  }
  if (auteurId === adversaireId) {
    throw new Error("Vous ne pouvez pas déclarer un match contre vous-même.");
  }

  const supabase = (await createClient());

  const profils = await getPublicProfiles([auteurId, adversaireId]);
  const incomplet = raisonProfilIncomplet(profils.get(auteurId));
  if (incomplet) throw new Error(incomplet);
  if (profils.get(adversaireId)?.is_deleted) {
    throw new Error("Ce compte a été supprimé.");
  }
  const erreurCompatibilite = verifierCompatibiliteDefi(
    versJoueurCompatibilite(profils.get(auteurId)),
    versJoueurCompatibilite(profils.get(adversaireId))
  );
  if (erreurCompatibilite) throw new Error(erreurCompatibilite);

  const [auteurActifs, adversaireActifs] = await Promise.all([
    getActiveChallengeMatchesInfo(auteurId),
    getActiveChallengeMatchesInfo(adversaireId),
  ]);
  if (auteurActifs.count >= auteurActifs.max || adversaireActifs.count >= adversaireActifs.max) {
    throw new Error(
      `Un des deux joueurs a déjà ${auteurActifs.max} matchs en attente de résultat. Il doit d'abord en terminer un avant d'en déclarer un nouveau.`
    );
  }

  const { count: matchActifAvecCetAdversaire } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .is("tournament_id", null)
    .in("statut", ["en_attente", "contre_proposition", "litige"])
    .or(`and(joueur1_id.eq.${auteurId},joueur2_id.eq.${adversaireId}),and(joueur1_id.eq.${adversaireId},joueur2_id.eq.${auteurId})`);
  if ((matchActifAvecCetAdversaire ?? 0) > 0) {
    throw new Error("Vous avez déjà un match en cours avec ce joueur.");
  }

  const { data: match, error } = await supabase
    .from("matches")
    .insert({ joueur1_id: auteurId, joueur2_id: adversaireId, statut: "en_attente" })
    .select()
    .single();
  if (error) throw error;

  return match;
}

/**
 * Un joueur propose un score : l'adversaire est notifié qu'il doit valider,
 * contre-proposer ou mettre en litige. Le vainqueur n'est jamais présumé
 * être celui qui saisit — un joueur peut donc saisir sa propre défaite.
 * Depuis 2026-07-31, il est désigné explicitement par l'appelant
 * (`vainqueurDeclare`, cf. "Qui a gagné ?" dans ScoreEntryForm) plutôt que
 * déduit de la position des chiffres dans le score, ce qui permet à la
 * saisie de respecter la même convention que l'affichage : score toujours
 * dans l'ordre vainqueur-perdant. Le score entré est revérifié par rapport
 * au vainqueur désigné (vainqueurScore) — sert de garde-fou si le
 * formulaire est contourné. Le résultat est reconverti dans l'ordre de
 * stockage stable joueur1/joueur2 (scoreDuPointDeVue) — cf. AGENTS.md. Si
 * abandonParId est fourni, le match s'est arrêté avant la fin normale : le
 * vainqueur est l'autre joueur quel que soit le score (vainqueurAbandon,
 * vainqueurDeclare est alors ignoré), et le score n'est validé que par
 * scoreErreurAbandon (format allégé, pas de règle de sets complets).
 *
 * Depuis 2026-09-11 (migration 023), prend aussi la date réelle de la
 * rencontre (`dateJouee`, obligatoire — cf. `dateJoueeErreur`, jamais dans le
 * futur) et un petit message personnel facultatif (`message`, cf.
 * `normaliserMessageScore`), tous deux saisis sur `ScoreEntryForm` en même
 * temps que le score. Le message est repris dans l'email de notification via
 * `blocMessagePersonnel`, même mécanique que le message de défi
 * (`challenges.message`).
 *
 * Depuis 2026-09-12 (migration 025), prend aussi `formatJeuChoisi` — le
 * format de jeu sélectionné sur `ScoreEntryForm` (cf. son prop
 * `formatJeuModifiable`) pour un match sans tournoi. C'est *cette* première
 * saisie qui fixe le format du match hors tournoi pour la suite
 * (contre-proposition, validation auto). Sur un tournoi, `formatJeuChoisi`
 * est ignoré : le format vient du tournoi, sauf si
 * `troisiemeSetSuperTieBreak` est vrai (tournoi classique, 3e set joué en
 * super tie-break). `contreProposer` peut alors réécrire cette exception.
 */
export async function proposerScore(
  matchId: string,
  proposePar: string,
  score: string,
  vainqueurDeclare: string | null,
  abandonParId?: string | null,
  dateJouee?: string | null,
  message?: string | null,
  formatJeuChoisi?: FormatJeu | null,
  troisiemeSetSuperTieBreak = false
) {
  const supabase = (await createClient());

  const raisonDate = dateJoueeErreur(dateJouee);
  if (raisonDate) throw new Error(raisonDate);
  const messagePropre = normaliserMessageScore(message);

  const { data: matchAvant, error: fetchError } = await supabase
    .from("matches")
    .select("joueur1_id, joueur2_id, tournament_id")
    .eq("id", matchId)
    .single();
  if (fetchError || !matchAvant) throw fetchError ?? new Error("Match introuvable");

  if (proposePar !== matchAvant.joueur1_id && proposePar !== matchAvant.joueur2_id) {
    throw new Error("Non autorisé");
  }

  const scoreSaisi = canoniserScore(score);
  const formatJeu = await formatPourSaisie(
    supabase,
    matchAvant.tournament_id,
    formatJeuChoisi ?? null,
    troisiemeSetSuperTieBreak
  );
  const formatStocke = matchAvant.tournament_id
    ? formatStockeTournoi(troisiemeSetSuperTieBreak, scoreSaisi, Boolean(abandonParId))
    : formatJeu;

  let vainqueurId: string;
  if (abandonParId) {
    const erreurAbandon = scoreErreurAbandon(scoreSaisi);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    vainqueurId = vainqueurAbandon(abandonParId, matchAvant.joueur1_id, matchAvant.joueur2_id);
  } else {
    const erreur = scoreErreur(scoreSaisi, formatJeu);
    if (erreur) throw new Error(erreur);
    if (!vainqueurDeclare || (vainqueurDeclare !== matchAvant.joueur1_id && vainqueurDeclare !== matchAvant.joueur2_id)) {
      throw new Error("Le vainqueur du match doit être précisé.");
    }
    const perdantDeclare = vainqueurDeclare === matchAvant.joueur1_id ? matchAvant.joueur2_id : matchAvant.joueur1_id;
    if (vainqueurScore(scoreSaisi, vainqueurDeclare, perdantDeclare, formatJeu) !== vainqueurDeclare) {
      throw new Error("Le score saisi ne correspond pas à une victoire du joueur désigné comme vainqueur.");
    }
    vainqueurId = vainqueurDeclare;
  }
  const perdantId = vainqueurId === matchAvant.joueur1_id ? matchAvant.joueur2_id : matchAvant.joueur1_id;
  const adversaireId = matchAvant.joueur1_id === proposePar ? matchAvant.joueur2_id : matchAvant.joueur1_id;

  // Stockage toujours dans l'ordre joueur1/joueur2, stable quel que soit qui
  // saisit ou qui a gagné (cf. score.ts) — converti ici uniquement pour
  // l'écriture en base ; le score reste vainqueur-perdant partout ailleurs
  // (formulaire, confirmation, notification).
  const scoreStocke = scoreDuPointDeVue(scoreSaisi, vainqueurId === matchAvant.joueur1_id);

  const { error } = await supabase
    .from("matches")
    .update({
      score_propose: scoreStocke,
      propose_par_id: proposePar,
      abandon_par_id: abandonParId ?? null,
      statut: "en_attente",
      nb_rappels_envoyes: 0,
      date_jouee: dateJouee,
      message_score: messagePropre,
      format_jeu: formatStocke,
      updated_at: new Date().toISOString(),
    })
    .eq("id", matchId);

  if (error) throw error;

  const delaiHeures = await delaiValidationScoreHeures(supabase);
  const profils = await getPublicProfiles([vainqueurId, perdantId, proposePar]);
  const vainqueurNom = echapperHtml(nomAffiche(profils.get(vainqueurId)));
  const perdantNom = echapperHtml(nomAffiche(profils.get(perdantId)));
  await notifierAdversaire(
    adversaireId,
    proposePar,
    (nom) => `${nom} a saisi un score`,
    (nom) =>
      abandonParId
        ? `<strong>${nom}</strong> a saisi le score <strong>${echapperHtml(scoreSaisi)}</strong> — victoire de <strong>${vainqueurNom}</strong> par abandon de <strong>${perdantNom}</strong>. Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`
        : `<strong>${nom}</strong> a saisi le score <strong>${echapperHtml(scoreSaisi)}</strong> — victoire de <strong>${vainqueurNom}</strong>.${phraseSuperTieBreak(formatStocke === "deux_sets_gagnants_super_tie_break")} Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`,
    { href: `${(await siteOrigin())}/challenges`, label: "Voir le match" },
    false,
    blocMessagePersonnel(messagePropre, nomAffiche(profils.get(proposePar))),
    Boolean(matchAvant.tournament_id)
  );
}

/**
 * L'adversaire valide le score proposé : le match passe en "valide" et
 * le classement ELO des deux joueurs est mis à jour. Le vainqueur est
 * recalculé ici à partir de match.score_propose (jamais reçu du client) —
 * ni propose_par_id ni un vainqueur_id fourni par le formulaire ne sont une
 * source de confiance pour cette information. Si le match s'est terminé par
 * abandon (match.abandon_par_id), le vainqueur est l'autre joueur, sans
 * dériver du score.
 */
export async function validerScore(matchId: string, userId: string) {
  const supabase = (await createClient());

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  // Seul un des deux joueurs peut valider un score (défense en profondeur en
  // plus de la RLS : l'action appelante ne tourne pas forcément avec une
  // session, cf. src/app/challenges/page.tsx).
  if (userId !== match.joueur1_id && userId !== match.joueur2_id) {
    throw new Error("Non autorisé");
  }

  const formatJeu = await formatJeuDuMatch(supabase, match.tournament_id, match.format_jeu ?? null);
  const vainqueurId = match.abandon_par_id
    ? vainqueurAbandon(match.abandon_par_id, match.joueur1_id, match.joueur2_id)
    : vainqueurScore(match.score_propose, match.joueur1_id, match.joueur2_id, formatJeu);
  if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");

  // Score toujours affiché vue vainqueur (cf. AGENTS.md) — match.score_propose
  // est stocké dans l'ordre joueur1/joueur2, pas dans l'ordre d'affichage.
  const scoreAffiche = scoreDuPointDeVue(match.score_propose, match.joueur1_id === vainqueurId);
  const validateurId = match.joueur1_id === match.propose_par_id ? match.joueur2_id : match.joueur1_id;
  await notifierAdversaire(
    match.propose_par_id,
    validateurId,
    (nom) => `${nom} a validé le score`,
    (nom) => `<strong>${nom}</strong> a validé le score <strong>${scoreAffiche}</strong>. Le classement ELO a été mis à jour.`,
    { href: `${(await siteOrigin())}/`, label: "Voir mon classement" },
    false,
    "",
    Boolean(match.tournament_id)
  );
}

/**
 * Après 72h sans réaction de l'adversaire (délai défini dans admin_settings,
 * décompté depuis la dernière proposition/contre-proposition —
 * matches.updated_at), le score est validé automatiquement et les deux
 * joueurs sont notifiés (personne n'a cliqué "valider", contrairement à
 * validerScore, donc les deux apprennent la nouvelle par email plutôt qu'un
 * seul). Sinon, une relance est envoyée au joueur qui n'a pas encore réagi
 * (propose_par_id est celui qui attend, l'autre est destinataire) et le
 * compteur de rappels envoyés est incrémenté (purement informatif pour la
 * décision elle-même, cf. délai ci-dessus, mais sert à ne pas relancer deux
 * fois pour rien si le batch tourne plus souvent que le délai ne l'exigerait
 * — cf. runScoreValidationBatch).
 *
 * `supabase` est injectable : appelée par le batch planifié (via le client
 * service-role, aucune session utilisateur n'est active pour ce job) mais
 * garde createClient() en valeur par défaut pour un éventuel appel
 * session-scopé. `dryRun` (propagé depuis `?dryRun=1` sur `/api/cron`, cf.
 * `runScoreValidationBatch`) simule sans rien écrire ni envoyer aucun email
 * réel — délégué à `applyEloAndClose`/`sendPlayerEmail`/`notifierAdversaire`, qui
 * savent chacun se comporter en dry-run.
 */
export async function relancerOuValiderAuto(
  matchId: string,
  supabase?: AnySupabaseClient,
  dryRun = false
) {
  supabase ??= await createClient();
  const delaiHeures = await delaiValidationScoreHeures(supabase);

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  const heuresEcoulees = (Date.now() - new Date(match.updated_at).getTime()) / 3_600_000;

  const formatJeu = await formatJeuDuMatch(supabase, match.tournament_id, match.format_jeu ?? null);
  const vainqueurId = match.abandon_par_id
    ? vainqueurAbandon(match.abandon_par_id, match.joueur1_id, match.joueur2_id)
    : vainqueurScore(match.score_propose, match.joueur1_id, match.joueur2_id, formatJeu);
  // Score toujours affiché vue vainqueur (cf. AGENTS.md) — match.score_propose
  // est stocké dans l'ordre joueur1/joueur2. Un score legacy illisible
  // (vainqueurId null, cf. le cas documenté dans AGENTS.md) retombe sur
  // l'ordre stocké tel quel plutôt que de faire échouer le rappel lui-même ;
  // la branche de validation auto ci-dessous continue elle de lever une
  // erreur dans ce cas, comme avant.
  const scoreAffiche = vainqueurId ? scoreDuPointDeVue(match.score_propose, match.joueur1_id === vainqueurId) : match.score_propose;

  if (heuresEcoulees >= delaiHeures) {
    if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");
    await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide_auto", supabase, dryRun);

    const profils = await getPublicProfiles([match.joueur1_id, match.joueur2_id]);
    await Promise.all(
      [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
        const { nom, nomHtml } = identitePartenaire(profils, joueurId, match.joueur1_id, match.joueur2_id);
        return notifierJoueur(
          joueurId,
          {
            sujet: `Score validé automatiquement — match contre ${nom}`,
            titre: "Score validé automatiquement",
            messageHtml: `Personne n'a réagi au score <strong>${echapperHtml(scoreAffiche)}</strong> de votre match contre <strong>${nomHtml}</strong> dans le délai imparti (${delaiHeures}h) : il a été validé automatiquement et le classement ELO mis à jour.`,
            url: `${(await siteOrigin())}/`,
            cta: "Voir mon classement",
          },
          dryRun
        );
      })
    );
  } else {
    const destinataireId = match.joueur1_id === match.propose_par_id ? match.joueur2_id : match.joueur1_id;
    await notifierAdversaire(
      destinataireId,
      match.propose_par_id,
      (nom) => `Rappel : ${nom} attend votre validation`,
      (nom) =>
        `<strong>${nom}</strong> attend toujours votre validation au score <strong>${echapperHtml(scoreAffiche)}</strong>. Validez, contre-proposez ou signalez un litige — sans validation sous ${delaiHeures}h depuis la proposition, il sera validé automatiquement.`,
      { href: `${(await siteOrigin())}/challenges`, label: "Voir le match" },
      dryRun,
      "",
      Boolean(match.tournament_id)
    );

    if (dryRun) {
      console.log(`[batch:dry-run] incrémenterait nb_rappels_envoyes pour le match ${matchId}`);
    } else {
      await supabase
        .from("matches")
        .update({ nb_rappels_envoyes: match.nb_rappels_envoyes + 1 })
        .eq("id", matchId);
    }
  }
}

/**
 * Balaie tous les matchs en attente de réaction (score proposé, statut
 * "en_attente" ou "contre_proposition" — jamais "litige", cf. l'invariant
 * documenté sur applyEloAndClose) et applique relancerOuValiderAuto à
 * chacun. relancerOuValiderAuto elle-même ne traite qu'un seul match à la
 * fois et n'avait jusqu'ici aucun appelant (cf. AGENTS.md) ; c'est ce
 * balayage, exécuté par le job planifié (src/lib/batch.ts), qui en fait un
 * mécanisme réellement actif. `dryRun` : cf. relancerOuValiderAuto.
 *
 * Chaque match est traité dans son propre try/catch — un `score_propose`
 * illisible sur un seul match (typiquement le match antérieur au 2026-07-29
 * déjà documenté comme cassé, cf. AGENTS.md) ne doit pas empêcher tous les
 * autres matchs, valides eux, de recevoir leur relance/validation auto.
 * Confirmé en préprod (2026-08-05) : sans cet isolement, une erreur
 * "Score invalide : impossible de déterminer le vainqueur." sur ce match
 * historique faisait échouer tout le batch d'un coup. Les échecs sont
 * comptés et loggés (matchId + message) plutôt que silencieusement avalés,
 * pour rester visibles dans les logs Vercel et dans la réponse JSON de
 * `/api/cron`.
 */
export async function runScoreValidationBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ traites: number; echecs: number }> {
  const { data: matches, error } = await supabase
    .from("matches")
    .select("id")
    .in("statut", ["en_attente", "contre_proposition"])
    .not("score_propose", "is", null);
  if (error) throw error;

  let traites = 0;
  let echecs = 0;
  for (const match of matches ?? []) {
    try {
      await relancerOuValiderAuto(match.id, supabase, dryRun);
      traites++;
    } catch (err) {
      echecs++;
      console.error(
        `[batch] relancerOuValiderAuto a échoué pour le match ${match.id} :`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { traites, echecs };
}

/** Jours après la création du match (matches.created_at — acceptation du
 * défi, ou déclaration directe via `declarerMatchNonPlanifie`) auxquels un
 * rappel est envoyé pour un match jamais joué (score_propose toujours null)
 * — le dernier seuil (30j) est aussi l'échéance finale, cf.
 * relancerOuAnnulerMatchsNonJoues. Comptés depuis created_at et non updated_at
 * : contrairement à relancerOuValiderAuto, aucune proposition de score n'a
 * encore eu lieu pour ce match. */
const JOURS_RAPPEL_MATCH_NON_JOUE = [7, 14, 21, 28, 29, 30];

/** Délai final (en heures, admin_settings.delai_premier_score_heures, 720h =
 * 30 jours par défaut) après lequel un match jamais joué est annulé — cf.
 * relancerOuAnnulerMatchsNonJoues. */
async function delaiPremierScoreHeures(supabase: AnySupabaseClient): Promise<number> {
  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "delai_premier_score_heures")
    .single();
  return (settingRow?.valeur as number) ?? 720;
}

/**
 * Relance ou annule un match "hors tournoi" (né d'un défi accepté, ou déclaré
 * directement via `declarerMatchNonPlanifie` — cf. son commentaire) jamais
 * joué (score_propose toujours null — contrairement à relancerOuValiderAuto,
 * qui ne traite que les matchs où un score a déjà été proposé). Un tel match
 * n'avait jusqu'ici aucune échéance et bloquait indéfiniment tout nouveau
 * défi/déclaration entre les deux mêmes joueurs (cf. migration 022, AGENTS.md
 * — la même échéance s'applique aux matchs déclarés depuis le 2026-09-11,
 * sans changement de code : seul le filtre de `runMatchNonJoueBatch`,
 * ci-dessous, a été élargi).
 *
 * Envoie un rappel aux deux joueurs à chaque seuil de
 * JOURS_RAPPEL_MATCH_NON_JOUE franchi depuis matches.created_at, un seul par
 * passage de batch (nb_rappels_envoyes avance d'un cran à la fois en usage
 * normal). Pour un match déjà plus vieux que tous les seuils lors de son
 * premier passage dans ce batch (ex. un match antérieur à cette fonctionnalité,
 * ou un batch resté silencieux plusieurs jours), le rattrapage annule
 * directement plutôt que d'envoyer rétroactivement les six rappels d'un coup.
 * nb_rappels_envoyes est réutilisé tel quel : il reste à 0 pour tout match qui
 * n'est jamais passé par ce batch, et proposerScore le remet de toute façon à
 * 0 dès qu'un score est enfin saisi (cf. son usage déjà existant dans
 * relancerOuValiderAuto) — pas de conflit possible entre les deux usages,
 * puisque celui-ci ne traite que des matchs où score_propose est encore null.
 *
 * Le match est annulé (statut -> "annule"), jamais supprimé en dur — même
 * convention que tournaments.ts/account.ts pour toute annulation de match non
 * terminal. `dryRun` : cf. relancerOuValiderAuto.
 */
async function relancerOuAnnulerMatchNonJoue(
  match: { id: string; joueur1_id: string; joueur2_id: string; created_at: string; nb_rappels_envoyes: number },
  delaiFinalHeures: number,
  supabase: AnySupabaseClient,
  dryRun: boolean
) {
  const joursEcoules = (Date.now() - new Date(match.created_at).getTime()) / 86_400_000;
  const seuilsFranchis = JOURS_RAPPEL_MATCH_NON_JOUE.filter((j) => joursEcoules >= j).length;

  if (seuilsFranchis <= match.nb_rappels_envoyes) return;

  const profils = await getPublicProfiles([match.joueur1_id, match.joueur2_id]);

  if (seuilsFranchis >= JOURS_RAPPEL_MATCH_NON_JOUE.length) {
    if (dryRun) {
      console.log(`[batch:dry-run] annulerait le match ${match.id} (aucun score saisi sous ${delaiFinalHeures}h)`);
    } else {
      const { error } = await supabase
        .from("matches")
        .update({ statut: "annule" })
        .eq("id", match.id)
        .eq("statut", "en_attente");
      if (error) throw error;
    }

    await Promise.all(
      [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
        const { nom, nomHtml } = identitePartenaire(profils, joueurId, match.joueur1_id, match.joueur2_id);
        return notifierJoueur(
          joueurId,
          {
            sujet: `Match annulé contre ${nom} — aucun score saisi`,
            titre: "Match annulé",
            messageHtml: `Aucun score n'a été saisi dans les 30 jours suivant votre match contre <strong>${nomHtml}</strong> : il est annulé et retiré de vos rencontres en cours. Vous pouvez lancer un nouveau défi (ou déclarer un match déjà joué) à tout moment.`,
            url: `${(await siteOrigin())}/challenges`,
            cta: "Voir mes défis",
          },
          dryRun
        );
      })
    );
    return;
  }

  const seuilJours = JOURS_RAPPEL_MATCH_NON_JOUE[match.nb_rappels_envoyes];
  const joursRestants = 30 - seuilJours;
  await Promise.all(
    [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
      const { nom, nomHtml } = identitePartenaire(profils, joueurId, match.joueur1_id, match.joueur2_id);
      return notifierJoueur(
        joueurId,
        {
          sujet: `Rappel : votre match contre ${nom} attend son score`,
          titre: "Match à jouer",
          messageHtml: `Votre match contre <strong>${nomHtml}</strong>, créé il y a ${seuilJours} jours, n'a toujours pas de score saisi. Sans saisie sous ${joursRestants} jour${joursRestants > 1 ? "s" : ""}, le match sera automatiquement annulé.`,
          url: `${(await siteOrigin())}/challenges`,
          cta: "Saisir le score",
        },
        dryRun
      );
    })
  );

  if (dryRun) {
    console.log(
      `[batch:dry-run] incrémenterait nb_rappels_envoyes (${match.nb_rappels_envoyes} -> ${seuilsFranchis}) pour le match ${match.id}`
    );
  } else {
    const { error } = await supabase
      .from("matches")
      .update({ nb_rappels_envoyes: seuilsFranchis })
      .eq("id", match.id);
    if (error) throw error;
  }
}

/**
 * Balaie tous les matchs "hors tournoi" (nés d'un défi, ou déclarés
 * directement via `declarerMatchNonPlanifie`) encore jamais joués (statut
 * "en_attente", score_propose toujours null) et applique
 * relancerOuAnnulerMatchNonJoue à chacun — même isolation par ligne que
 * runScoreValidationBatch : un échec sur un match ne doit pas empêcher les
 * autres d'être traités. Filtre élargi le 2026-09-11 de `challenge_id is not
 * null` à `tournament_id is null` pour couvrir aussi les matchs déclarés
 * (mêmes deux catégories que `getActiveChallengeMatchesInfo`, cf.
 * challenges.ts) — un match de tournoi, seul cas à exclure, a toujours
 * `tournament_id` renseigné. `dryRun` : cf. relancerOuValiderAuto.
 */
export async function runMatchNonJoueBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ traites: number; echecs: number }> {
  const delaiFinalHeures = await delaiPremierScoreHeures(supabase);

  const { data: matches, error } = await supabase
    .from("matches")
    .select("id, joueur1_id, joueur2_id, created_at, nb_rappels_envoyes")
    .is("tournament_id", null)
    .eq("statut", "en_attente")
    .is("score_propose", null);
  if (error) throw error;

  let traites = 0;
  let echecs = 0;
  for (const match of matches ?? []) {
    try {
      await relancerOuAnnulerMatchNonJoue(match, delaiFinalHeures, supabase, dryRun);
      traites++;
    } catch (err) {
      echecs++;
      console.error(
        `[batch] relancerOuAnnulerMatchNonJoue a échoué pour le match ${match.id} :`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { traites, echecs };
}

/**
 * L'adversaire conteste : il doit soumettre sa propre contre-proposition,
 * qui devra à son tour être validée par le premier joueur. Mêmes règles de
 * désignation explicite du vainqueur et de gestion de l'abandon que
 * proposerScore ci-dessus — y compris dateJouee/message (cf. son
 * commentaire) : une contre-proposition écrase la date/le message de la
 * proposition initiale, même logique que score_propose lui-même (toujours
 * la dernière saisie qui fait foi tant que rien n'est validé).
 */
export async function contreProposer(
  matchId: string,
  proposePar: string,
  score: string,
  vainqueurDeclare: string | null,
  abandonParId?: string | null,
  dateJouee?: string | null,
  message?: string | null,
  troisiemeSetSuperTieBreak = false
) {
  const supabase = (await createClient());

  const raisonDate = dateJoueeErreur(dateJouee);
  if (raisonDate) throw new Error(raisonDate);
  const messagePropre = normaliserMessageScore(message);

  // Le propose_par_id d'AVANT l'update est le destinataire de la
  // notification (celui dont le score initial est contesté).
  const { data: matchAvant, error: fetchError } = await supabase
    .from("matches")
    .select("propose_par_id, joueur1_id, joueur2_id, tournament_id, format_jeu")
    .eq("id", matchId)
    .single();
  if (fetchError || !matchAvant) throw fetchError ?? new Error("Match introuvable");

  if (proposePar !== matchAvant.joueur1_id && proposePar !== matchAvant.joueur2_id) {
    throw new Error("Non autorisé");
  }

  // Hors tournoi, le format reste celui de la première saisie. Sur un
  // tournoi, la contre-proposition peut cocher ou décocher le 3e set en
  // super tie-break : c'est le même fait que le score.
  const scoreSaisi = canoniserScore(score);
  const formatJeu = matchAvant.tournament_id
    ? await formatPourSaisie(supabase, matchAvant.tournament_id, null, troisiemeSetSuperTieBreak)
    : await formatJeuDuMatch(supabase, null, matchAvant.format_jeu ?? null);
  const formatStocke = matchAvant.tournament_id
    ? formatStockeTournoi(troisiemeSetSuperTieBreak, scoreSaisi, Boolean(abandonParId))
    : null;

  let vainqueurId: string;
  if (abandonParId) {
    const erreurAbandon = scoreErreurAbandon(scoreSaisi);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    vainqueurId = vainqueurAbandon(abandonParId, matchAvant.joueur1_id, matchAvant.joueur2_id);
  } else {
    const erreur = scoreErreur(scoreSaisi, formatJeu);
    if (erreur) throw new Error(erreur);
    if (!vainqueurDeclare || (vainqueurDeclare !== matchAvant.joueur1_id && vainqueurDeclare !== matchAvant.joueur2_id)) {
      throw new Error("Le vainqueur du match doit être précisé.");
    }
    const perdantDeclare = vainqueurDeclare === matchAvant.joueur1_id ? matchAvant.joueur2_id : matchAvant.joueur1_id;
    if (vainqueurScore(scoreSaisi, vainqueurDeclare, perdantDeclare, formatJeu) !== vainqueurDeclare) {
      throw new Error("Le score saisi ne correspond pas à une victoire du joueur désigné comme vainqueur.");
    }
    vainqueurId = vainqueurDeclare;
  }
  const perdantId = vainqueurId === matchAvant.joueur1_id ? matchAvant.joueur2_id : matchAvant.joueur1_id;

  const scoreStocke = scoreDuPointDeVue(scoreSaisi, vainqueurId === matchAvant.joueur1_id);

  const { error } = await supabase
    .from("matches")
    .update({
      score_propose: scoreStocke,
      propose_par_id: proposePar,
      abandon_par_id: abandonParId ?? null,
      statut: "contre_proposition",
      nb_rappels_envoyes: 0,
      date_jouee: dateJouee,
      message_score: messagePropre,
      ...(matchAvant.tournament_id ? { format_jeu: formatStocke } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", matchId);

  if (error) throw error;

  const delaiHeures = await delaiValidationScoreHeures(supabase);
  const profils = await getPublicProfiles([vainqueurId, perdantId, proposePar]);
  const vainqueurNom = echapperHtml(nomAffiche(profils.get(vainqueurId)));
  const perdantNom = echapperHtml(nomAffiche(profils.get(perdantId)));
  await notifierAdversaire(
    matchAvant.propose_par_id,
    proposePar,
    (nom) => `${nom} a fait une contre-proposition`,
    (nom) =>
      abandonParId
        ? `<strong>${nom}</strong> a fait une contre-proposition : <strong>${echapperHtml(scoreSaisi)}</strong> — victoire de <strong>${vainqueurNom}</strong> par abandon de <strong>${perdantNom}</strong>. Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`
        : `<strong>${nom}</strong> a fait une contre-proposition : <strong>${echapperHtml(scoreSaisi)}</strong> — victoire de <strong>${vainqueurNom}</strong>.${phraseSuperTieBreak(formatStocke === "deux_sets_gagnants_super_tie_break")} Validez, contre-proposez ou signalez un litige. Sans réaction sous ${delaiHeures}h, le score sera validé automatiquement.`,
    { href: `${(await siteOrigin())}/challenges`, label: "Voir le match" },
    false,
    blocMessagePersonnel(messagePropre, nomAffiche(profils.get(proposePar))),
    Boolean(matchAvant.tournament_id)
  );
}

/**
 * L'organisateur saisit et valide directement le score d'un match de son
 * tournoi — aucune confirmation des joueurs n'est requise, contrairement au
 * parcours propose/valide standard (autorité de l'organisateur sur le
 * résultat de son propre tournoi). Réutilise applyEloAndClose telle quelle ;
 * la RLS sur matches et apply_elo_update autorisent désormais l'organisateur
 * du tournoi en plus des deux joueurs (cf. migration
 * 009_organizer_score_entry.sql). L'organisateur n'étant pas un joueur, il
 * désigne le vainqueur explicitement ("Qui a gagné ?", cf. ScoreEntryForm)
 * comme pour proposerScore/contreProposer — même conversion vers l'ordre de
 * stockage joueur1/joueur2 avant écriture. Prend aussi dateJouee/messageJoueur
 * (cf. proposerScore) — le paramètre est nommé `messageJoueur` et non
 * `message`, ce dernier nom étant déjà pris plus bas par le corps HTML de
 * l'email envoyé aux deux joueurs.
 */
export async function saisirScoreOrganisateur(
  matchId: string,
  score: string,
  vainqueurDeclare: string | null,
  abandonParId: string | null | undefined,
  userId: string,
  dateJouee?: string | null,
  messageJoueur?: string | null,
  troisiemeSetSuperTieBreak = false
) {
  const supabase = (await createClient());

  const raisonDate = dateJoueeErreur(dateJouee);
  if (raisonDate) throw new Error(raisonDate);
  const messagePropre = normaliserMessageScore(messageJoueur);

  const { data: match, error } = await supabase.from("matches").select("*").eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  // Seul l'organisateur du tournoi de ce match peut saisir un résultat sans
  // validation des joueurs (défense en profondeur en plus de la RLS/RPC).
  if (!match.tournament_id) {
    throw new Error("Ce match n'appartient à aucun tournoi.");
  }
  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("organisateur_id")
    .eq("id", match.tournament_id)
    .single();
  if (!tournoi || tournoi.organisateur_id !== userId) {
    throw new Error("Non autorisé");
  }

  const scoreSaisi = canoniserScore(score);
  const formatJeu = await formatPourSaisie(supabase, match.tournament_id, null, troisiemeSetSuperTieBreak);
  const formatStocke = formatStockeTournoi(troisiemeSetSuperTieBreak, scoreSaisi, Boolean(abandonParId));

  let vainqueurId: string;
  if (abandonParId) {
    const erreurAbandon = scoreErreurAbandon(scoreSaisi);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    vainqueurId = vainqueurAbandon(abandonParId, match.joueur1_id, match.joueur2_id);
  } else {
    const erreur = scoreErreur(scoreSaisi, formatJeu);
    if (erreur) throw new Error(erreur);
    if (!vainqueurDeclare || (vainqueurDeclare !== match.joueur1_id && vainqueurDeclare !== match.joueur2_id)) {
      throw new Error("Le vainqueur du match doit être précisé.");
    }
    const perdantDeclare = vainqueurDeclare === match.joueur1_id ? match.joueur2_id : match.joueur1_id;
    if (vainqueurScore(scoreSaisi, vainqueurDeclare, perdantDeclare, formatJeu) !== vainqueurDeclare) {
      throw new Error("Le score saisi ne correspond pas à une victoire du joueur désigné comme vainqueur.");
    }
    vainqueurId = vainqueurDeclare;
  }

  const scoreStocke = scoreDuPointDeVue(scoreSaisi, vainqueurId === match.joueur1_id);

  const { error: scoreError } = await supabase
    .from("matches")
    .update({
      score_propose: scoreStocke,
      propose_par_id: vainqueurId,
      abandon_par_id: abandonParId ?? null,
      date_jouee: dateJouee,
      message_score: messagePropre,
      format_jeu: formatStocke,
    })
    .eq("id", matchId);
  if (scoreError) throw scoreError;

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide");

  const perdantId = vainqueurId === match.joueur1_id ? match.joueur2_id : match.joueur1_id;
  const tournamentNom = match.tournament_id
    ? (await supabase.from("tournaments").select("nom").eq("id", match.tournament_id).single()).data?.nom
    : null;
  const profils = await getPublicProfiles([match.joueur1_id, match.joueur2_id, userId]);
  const vainqueurNom = echapperHtml(nomAffiche(profils.get(vainqueurId)));
  const perdantNom = echapperHtml(nomAffiche(profils.get(perdantId)));
  const organisateurNom = nomAffiche(profils.get(userId));
  const tournamentNomEsc = echapperHtml(tournamentNom);
  const issue = abandonParId
    ? `par abandon de <strong>${perdantNom}</strong>`
    : `sur le score de <strong>${echapperHtml(scoreSaisi)}</strong>${phraseSuperTieBreak(formatStocke === "deux_sets_gagnants_super_tie_break")}`;

  await Promise.all(
    [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
      const { nom, nomHtml } = identitePartenaire(profils, joueurId, match.joueur1_id, match.joueur2_id);
      return notifierJoueur(joueurId, {
        sujet: `Résultat enregistré contre ${nom}${tournamentNom ? ` — ${tournamentNom}` : ""}`,
        titre: "Résultat de match enregistré",
        messageHtml: `L'organisateur${tournamentNom ? ` du tournoi <strong>${tournamentNomEsc}</strong>` : ""} a déclaré le résultat de votre match contre <strong>${nomHtml}</strong> : victoire de <strong>${vainqueurNom}</strong> ${issue}.`,
        url: `${(await siteOrigin())}/`,
        cta: "Voir mon classement",
        apresCtaHtml: blocMessagePersonnel(messagePropre, organisateurNom),
      });
    })
  );
}

/**
 * Un joueur met la rencontre en litige : le match est annulé et exclu
 * du calcul du classement ELO.
 */
export async function mettreEnLitige(matchId: string, userId: string) {
  const supabase = (await createClient());

  const { data: match, error: fetchError } = await supabase
    .from("matches")
    .select("joueur1_id, joueur2_id, propose_par_id, pool_id, tournament_id")
    .eq("id", matchId)
    .single();
  if (fetchError || !match) throw fetchError ?? new Error("Match introuvable");

  if (userId !== match.joueur1_id && userId !== match.joueur2_id) {
    throw new Error("Non autorisé");
  }

  // `.select()` pour distinguer une vraie mise à jour d'un no-op RLS (0 ligne) :
  // sans ça, un appel non autorisé renvoyait error=null et l'email partait
  // quand même (faille M8, flood d'emails). On ne notifie que si une ligne a
  // effectivement changé.
  const { data: updated, error } = await supabase
    .from("matches")
    .update({ statut: "annule" })
    .eq("id", matchId)
    .select("id");
  if (error) throw error;
  if (!updated || updated.length === 0) return;

  const contestataireId = match.joueur1_id === match.propose_par_id ? match.joueur2_id : match.joueur1_id;
  await notifierAdversaire(
    match.propose_par_id,
    contestataireId,
    (nom) => `${nom} a mis le match en litige`,
    (nom) => `<strong>${nom}</strong> conteste le score et a mis le match en litige. Il est annulé et exclu du classement ELO.`,
    undefined,
    false,
    "",
    Boolean(match.tournament_id)
  );

  // Un match de poule annulé par litige peut être le dernier match non
  // terminal de sa poule : tente la clôture, même best-effort que dans
  // applyEloAndClose (le batch quotidien rattrape un échec).
  if (match.pool_id) {
    try {
      await cloturerPouleSiTerminee(match.pool_id, supabase);
    } catch (err) {
      console.error(`[poule] clôture de la poule ${match.pool_id} échouée :`, err);
    }
  }
}

/**
 * Annule un défi déjà accepté, depuis l'un ou l'autre joueur. Le match né de
 * l'acceptation passe à "annule" (jamais supprimé — même convention que
 * l'annulation automatique à 30 jours et que account.ts). Le défi reste
 * "accepted" : c'est le statut du match qui libère le plafond et la règle
 * anti-double-engagement. Réservé à un match sans score (`en_attente`,
 * `score_propose` null, `challenge_id` renseigné, hors tournoi) — un score
 * déjà proposé se traite par validation, contre-proposition ou litige.
 * Notifie l'autre joueur.
 */
export async function annulerDefiAccepte(matchId: string, userId: string) {
  const supabase = (await createClient());

  const { data: match, error: fetchError } = await supabase
    .from("matches")
    .select("joueur1_id, joueur2_id, challenge_id, tournament_id, statut, score_propose")
    .eq("id", matchId)
    .single();
  if (fetchError || !match) throw fetchError ?? new Error("Match introuvable");

  const refus = raisonRefusAnnulationDefiAccepte(match, userId);
  if (refus) throw new Error(refus);

  const autreId = userId === match.joueur1_id ? match.joueur2_id : match.joueur1_id;

  // Filtres repris dans l'UPDATE : un score saisi entre la lecture et
  // l'écriture ne doit pas être écrasé. `.select()` distingue une vraie
  // mise à jour d'un no-op (0 ligne) — on ne notifie que dans le premier cas.
  const { data: updated, error } = await supabase
    .from("matches")
    .update({ statut: "annule" })
    .eq("id", matchId)
    .eq("statut", "en_attente")
    .is("score_propose", null)
    .not("challenge_id", "is", null)
    .is("tournament_id", null)
    .select("id");
  if (error) throw error;
  if (!updated || updated.length === 0) {
    throw new Error("Ce défi ne peut plus être annulé : un score a déjà été saisi, ou le match est déjà terminé.");
  }

  await notifierAdversaire(
    autreId,
    userId,
    (nom) => `${nom} a annulé le défi`,
    (nom) =>
      `<strong>${nom}</strong> a annulé le défi accepté entre vous. Le match est retiré de vos rencontres en cours : vous pouvez vous défier à nouveau.`,
    { href: `${(await siteOrigin())}/challenges`, label: "Voir mes défis" }
  );
}

async function applyEloAndClose(
  matchId: string,
  joueur1Id: string,
  joueur2Id: string,
  vainqueurId: string,
  statutFinal: "valide" | "valide_auto",
  supabase?: AnySupabaseClient,
  dryRun = false
) {
  supabase ??= await createClient();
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

  // Garde anti-rejeu : un match déjà terminal ne doit jamais repasser par le
  // calcul ELO (sinon un participant rejouant l'action "valider" ré-appliquerait
  // indéfiniment le gain et incrémenterait nb_matchs_joues). Le batch filtre
  // déjà les matchs terminaux en amont, mais un rejeu direct de validerScore ne
  // le ferait pas.
  const { data: statutActuel } = await supabase
    .from("matches")
    .select("statut")
    .eq("id", matchId)
    .single();
  if (statutActuel && ["valide", "valide_auto", "annule"].includes(statutActuel.statut)) {
    throw new Error("Ce match est déjà clôturé.");
  }

  const scoreJoueur1 = vainqueurId === joueur1Id ? 1 : 0;

  const result = computeNewRatings(
    profil1.elo_rating,
    profil2.elo_rating,
    scoreJoueur1,
    profil1.nb_matchs_joues,
    profil2.nb_matchs_joues
  );

  if (dryRun) {
    console.log(
      `[batch:dry-run] validerait le match ${matchId} (${statutFinal}) — vainqueur ${vainqueurId} — ELO ${profil1.elo_rating}->${result.newRatingA} / ${profil2.elo_rating}->${result.newRatingB}`
    );
    return;
  }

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

  // Clôture via la fonction security definer close_match_with_result plutôt
  // qu'un update direct : le trigger protege_transitions_match interdit
  // désormais à un joueur de poser statut='valide'/vainqueur_id en direct
  // (cf. migration 019, faille H8/M5). La fonction vérifie l'appelant et pose
  // le drapeau transaction-local reconnu par le trigger.
  const { error: closeError } = await supabase.rpc("close_match_with_result", {
    p_match_id: matchId,
    p_vainqueur_id: vainqueurId,
    p_statut: statutFinal,
  });
  if (closeError) throw closeError;

  // Si ce match appartient à un tableau à élimination directe (round non
  // nul), fait apparaître le match du tour suivant dès que ses deux
  // occupants sont connus (cf. advance_tournament_bracket, security definer,
  // supabase/schema.sql) — pas d'action requise de l'organisateur.
  const { data: matchTermine } = await supabase
    .from("matches")
    .select("tournament_id, round, pool_id")
    .eq("id", matchId)
    .single();
  if (matchTermine?.tournament_id && matchTermine.round !== null) {
    await supabase.rpc("advance_tournament_bracket", { p_match_id: matchId });
  }

  await awardTrophies(joueur1Id, supabase);
  await awardTrophies(joueur2Id, supabase);

  // Si ce match appartient à une poule, tente la clôture de celle-ci (le
  // classement final n'est posé que si c'était le dernier match, cf.
  // cloturer_poule_si_terminee). Best-effort : le match lui-même est déjà
  // validé à ce stade, un échec ici ne doit pas faire échouer la validation —
  // le batch quotidien (runPoolClosureBatch) rattrapera la clôture manquée.
  if (matchTermine?.pool_id) {
    try {
      await cloturerPouleSiTerminee(matchTermine.pool_id, supabase, dryRun);
    } catch (err) {
      console.error(`[poule] clôture de la poule ${matchTermine.pool_id} échouée :`, err);
    }
  }
}

async function delaiReponseNonInscritHeures(supabase: AnySupabaseClient): Promise<number> {
  const { data } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "delai_reponse_defi_non_inscrit_heures")
    .maybeSingle();
  const n = Number(data?.valeur);
  return Number.isFinite(n) && n > 0 ? n : 168;
}

/**
 * Saisie d'un score + invitation d'un non-inscrit (ou retombée sur le flux
 * classique si l'email appartient déjà à un compte). Compte dans le plafond
 * de 3 matchs actifs. L'ELO n'est appliqué que lorsque B valide.
 */
export async function declarerMatchInvite(params: {
  auteurId: string;
  invitedEmail: string;
  score: string;
  vainqueurDeclare: string | null;
  abandonParId?: string | null;
  dateJouee?: string | null;
  message?: string | null;
  formatJeu?: string | null;
}) {
  const erreurEmail = emailInviteErreur(params.invitedEmail);
  if (erreurEmail) throw new Error(erreurEmail);
  const profilAuteur = await getPublicProfiles([params.auteurId]);
  const incomplet = raisonProfilIncomplet(profilAuteur.get(params.auteurId));
  if (incomplet) throw new Error(incomplet);
  const invitedEmail = normaliserEmailInvite(params.invitedEmail);
  if (params.formatJeu && !estFormatJeu(params.formatJeu)) {
    throw new Error("Format de jeu invalide.");
  }
  const formatJeu = estFormatJeu(params.formatJeu) ? params.formatJeu : FORMAT_JEU_PAR_DEFAUT;

  const existant = await findUserByEmail(invitedEmail);
  if (existant) {
    if (existant.is_deleted) throw new Error("Ce compte a été supprimé.");
    if (existant.id === params.auteurId) {
      throw new Error("Vous ne pouvez pas déclarer un match contre vous-même.");
    }
    const match = await declarerMatchNonPlanifie(params.auteurId, existant.id);
    await proposerScore(
      match.id,
      params.auteurId,
      params.score,
      idInviteOuAuteur(params.vainqueurDeclare, params.auteurId, existant.id),
      idInviteOuAuteur(params.abandonParId, params.auteurId, existant.id),
      params.dateJouee,
      params.message,
      formatJeu
    );
    return { kind: "inscrit" as const, matchId: match.id };
  }

  const stocke = normaliserScoreInvite({
    auteurId: params.auteurId,
    score: params.score,
    vainqueurDeclare: params.vainqueurDeclare,
    abandonParId: params.abandonParId,
    formatJeu,
  });
  const raisonDate = dateJoueeErreur(params.dateJouee);
  if (raisonDate) throw new Error(raisonDate);
  const messagePropre = normaliserMessageScore(params.message);

  const supabase = (await createClient());
  const actifs = await getActiveChallengeMatchesInfo(params.auteurId);
  if (actifs.count >= actifs.max) {
    throw new Error(
      `Vous avez déjà ${actifs.max} matchs en attente de résultat. Terminez-en un avant d'en déclarer un nouveau.`
    );
  }

  const { count: dejaCetEmail } = await supabase
    .from("match_proposals")
    .select("id", { count: "exact", head: true })
    .eq("auteur_id", params.auteurId)
    .eq("statut", "en_attente")
    .eq("invited_email", invitedEmail);
  if ((dejaCetEmail ?? 0) > 0) {
    throw new Error("Vous avez déjà une invitation de match en attente vers cette adresse email.");
  }

  const heures = await delaiReponseNonInscritHeures(supabase);
  const expiresAt = new Date(Date.now() + heures * 3_600_000).toISOString();

  const { data: proposal, error } = await supabase
    .from("match_proposals")
    .insert({
      auteur_id: params.auteurId,
      invited_email: invitedEmail,
      score_propose: stocke.scoreStocke,
      format_jeu: formatJeu,
      vainqueur_est_auteur: stocke.vainqueurEstAuteur,
      abandon_par: stocke.abandonPar,
      date_jouee: params.dateJouee,
      message_score: messagePropre,
      expires_at: expiresAt,
    })
    .select("id, expires_at")
    .single();
  if (error || !proposal) throw error ?? new Error("Impossible d'enregistrer cette invitation.");

  let inviteUrl: string;
  try {
    const invitation = await insererInvitation({
      kind: "match",
      resourceId: proposal.id,
      createdById: params.auteurId,
      invitedEmail,
      expiresAt,
    });
    inviteUrl = invitation.url;
  } catch (err) {
    await supabase
      .from("match_proposals")
      .update({ statut: "annulee" })
      .eq("id", proposal.id)
      .eq("statut", "en_attente");
    throw err;
  }

  const profils = await getPublicProfiles([params.auteurId]);
  const auteurNom = nomAffiche(profils.get(params.auteurId));
  const scoreAffiche = scoreInviteAffiche(stocke.scoreStocke, stocke.vainqueurEstAuteur);
  await envoyerEmailInvitationMatch({
    to: invitedEmail,
    auteurNom,
    score: scoreAffiche,
    dateJouee: formatDate(params.dateJouee) ?? "",
    inviteUrl,
    message: messagePropre,
    echeance: formatDate(proposal.expires_at) ?? "",
  });

  return { kind: "invite" as const, proposalId: proposal.id, inviteUrl };
}

export async function annulerPropositionMatch(proposalId: string, auteurId: string) {
  const supabase = (await createClient());
  const { data: proposal, error: fetchError } = await supabase
    .from("match_proposals")
    .select("invited_email")
    .eq("id", proposalId)
    .eq("auteur_id", auteurId)
    .eq("statut", "en_attente")
    .single();
  if (fetchError || !proposal) throw fetchError ?? new Error("Invitation introuvable");

  const { error } = await supabase
    .from("match_proposals")
    .update({ statut: "annulee" })
    .eq("id", proposalId)
    .eq("auteur_id", auteurId)
    .eq("statut", "en_attente");
  if (error) throw error;

  await annulerInvitationRessource("match", proposalId);

  const profils = await getPublicProfiles([auteurId]);
  const auteurNom = nomAffiche(profils.get(auteurId));
  await sendPlayerEmail(
    proposal.invited_email,
    `${auteurNom} a annulé l'invitation à enregistrer un match`,
    emailTemplate(
      "Invitation annulée",
      `<strong>${echapperHtml(auteurNom)}</strong> a annulé l'invitation à enregistrer un match sur Openranking.`,
      `${(await siteOrigin())}/`,
      "Voir Openranking"
    )
  );
}

export async function notifierAuteurInvitationMatchRefusee(auteurId: string, proposalId: string) {
  const admin = createAdminClient();
  const { data: proposal } = await admin
    .from("match_proposals")
    .select("invited_email, auteur_id")
    .eq("id", proposalId)
    .maybeSingle();
  const email = proposal?.auteur_id === auteurId ? proposal.invited_email : null;
  await notifierJoueur(auteurId, {
    sujet: email ? `${email} a refusé d'enregistrer le match` : "L'invité a refusé d'enregistrer le match",
    titre: "Invitation refusée",
    messageHtml: email
      ? `<strong>${echapperHtml(email)}</strong> a refusé de s'inscrire pour enregistrer le match. Aucun résultat n'a été comptabilisé. Vous pouvez en déclarer un autre.`
      : `La personne invitée a refusé de s'inscrire pour enregistrer le match. Aucun résultat n'a été comptabilisé. Vous pouvez en déclarer un autre.`,
    url: `${(await siteOrigin())}/challenges/new-match`,
    cta: "Déclarer un match",
  });
}

export async function expireStaleMatchProposals(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ traites: number; echecs: number }> {
  const { data: expires, error } = await supabase
    .from("match_proposals")
    .select("id, auteur_id, invited_email")
    .eq("statut", "en_attente")
    .lt("expires_at", new Date().toISOString());
  if (error) throw error;
  if (!expires || expires.length === 0) return { traites: 0, echecs: 0 };

  let traites = 0;
  let echecs = 0;
  for (const proposal of expires) {
    try {
      if (dryRun) {
        console.log(`[batch:dry-run] expirerait la proposition de match ${proposal.id}`);
      } else {
        const { error: updateError } = await supabase
          .from("match_proposals")
          .update({ statut: "expiree" })
          .eq("id", proposal.id)
          .eq("statut", "en_attente");
        if (updateError) throw updateError;
        await supabase
          .from("invitations")
          .update({ statut: "expiree" })
          .eq("kind", "match")
          .eq("resource_id", proposal.id)
          .eq("statut", "en_attente");
      }

      await notifierJoueur(
        proposal.auteur_id,
        {
          sujet: `Votre invitation de match à ${proposal.invited_email} a expiré`,
          titre: "Invitation expirée",
          messageHtml: `Personne ne s'est inscrit avec l'adresse <strong>${echapperHtml(proposal.invited_email)}</strong> pour valider le score dans le délai imparti. L'invitation est close, aucun résultat n'a été comptabilisé.`,
          url: `${(await siteOrigin())}/challenges/new-match`,
          cta: "Déclarer un match",
        },
        dryRun
      );
      traites += 1;
    } catch (err) {
      echecs += 1;
      console.error(`[batch] proposition de match ${proposal.id} :`, err);
    }
  }

  return { traites, echecs };
}
