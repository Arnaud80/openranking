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
import { raisonActionMatch } from "@/lib/match-lifecycle";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/** Colonnes publiques de `matches`, alignées sur les privilèges SQL :
 * `message_score` est personnel et lu via `lire_messages_score_match`. */
export const COLONNES_MATCH_PUBLIC =
  "id, tournament_id, challenge_id, pool_id, round, bracket_position, joueur1_id, joueur2_id, score_propose, propose_par_id, vainqueur_id, statut, nb_rappels_envoyes, abandon_par_id, date_jouee, format_jeu, created_at, updated_at";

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
 * L'INSERT passe par la RPC `declarer_match_non_planifie` : les écritures
 * directes de `matches` sont révoquées depuis 1.13.2. La transaction revérifie
 * les mêmes garde-fous qu'un défi normal — acteur issu de `auth.uid()`, deux
 * profils complets et confirmés, compatibilité de mixité, plafond de trois
 * engagements et absence de second match actif avec la même personne — sous
 * les verrous des deux joueurs. Le pré-contrôle `getActiveChallengeMatchesInfo`
 * sert uniquement à expliquer le blocage dans l'interface avant le clic.
 */
export async function declarerMatchNonPlanifie(auteurId: string, adversaireId: string) {
  if (!UUID_RE.test(adversaireId) || !UUID_RE.test(auteurId)) {
    throw new Error("Adversaire invalide.");
  }
  if (auteurId === adversaireId) {
    throw new Error("Vous ne pouvez pas déclarer un match contre vous-même.");
  }

  const supabase = await createClient();
  // Verrous utilisateurs, profil/mixité, plafonds et paire active sont
  // revérifiés dans la RPC : les précontrôles d'affichage ne suffisent pas
  // contre deux onglets ou une acceptation de défi concurrente.
  const { data: match, error } = await supabase.rpc("declarer_match_non_planifie", {
    p_auteur_id: auteurId,
    p_adversaire_id: adversaireId,
  });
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
    .select("joueur1_id, joueur2_id, tournament_id, statut, score_propose, propose_par_id")
    .eq("id", matchId)
    .single();
  if (fetchError || !matchAvant) throw fetchError ?? new Error("Match introuvable");

  const refusCycle = raisonActionMatch(matchAvant, "proposition_initiale", proposePar);
  if (refusCycle) throw new Error(refusCycle);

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
    const erreurAbandon = scoreErreurAbandon(scoreSaisi, formatJeu);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    const vainqueurAbandonId = vainqueurAbandon(abandonParId, matchAvant.joueur1_id, matchAvant.joueur2_id);
    if (!vainqueurAbandonId) throw new Error("Précisez qui a abandonné : ce joueur doit participer au match.");
    vainqueurId = vainqueurAbandonId;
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

  const { error } = await supabase.rpc("proposer_score_match", {
    p_match_id: matchId,
    p_acteur_id: proposePar,
    p_score_propose: scoreStocke,
    p_abandon_par_id: abandonParId ?? null,
    p_date_jouee: dateJouee ?? null,
    p_message_score: messagePropre,
    p_format_jeu: formatStocke,
    p_remplacer_format: true,
    p_contre_proposition: false,
    p_score_attendu: matchAvant.score_propose,
    p_propose_par_attendu: matchAvant.propose_par_id,
  });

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

  const { data: match, error } = await supabase.from("matches").select(COLONNES_MATCH_PUBLIC).eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");

  // Seul un des deux joueurs peut valider un score (défense en profondeur en
  // plus de la RLS : l'action appelante ne tourne pas forcément avec une
  // session, cf. src/app/challenges/page.tsx).
  if (userId !== match.joueur1_id && userId !== match.joueur2_id) {
    throw new Error("Non autorisé");
  }
  const refusCycle = raisonActionMatch(match, "validation", userId);
  if (refusCycle) throw new Error(refusCycle);

  const formatJeu = await formatJeuDuMatch(supabase, match.tournament_id, match.format_jeu ?? null);
  const vainqueurId = match.abandon_par_id
    ? vainqueurAbandon(match.abandon_par_id, match.joueur1_id, match.joueur2_id)
    : vainqueurScore(match.score_propose, match.joueur1_id, match.joueur2_id, formatJeu);
  if (!vainqueurId) throw new Error("Score invalide : impossible de déterminer le vainqueur.");

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide", supabase, false, {
    acteurId: userId,
    scoreAttendu: match.score_propose,
  });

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

  const { data: match, error } = await supabase.from("matches").select(COLONNES_MATCH_PUBLIC).eq("id", matchId).single();
  if (error || !match) throw error ?? new Error("Match introuvable");
  if (
    (match.statut !== "en_attente" && match.statut !== "contre_proposition") ||
    !match.score_propose ||
    !match.propose_par_id
  ) {
    throw new Error("Ce match n'attend plus de validation de score.");
  }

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
    await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide_auto", supabase, dryRun, {
      acteurId: null,
      scoreAttendu: match.score_propose,
    });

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
    .select("propose_par_id, joueur1_id, joueur2_id, tournament_id, format_jeu, statut, score_propose")
    .eq("id", matchId)
    .single();
  if (fetchError || !matchAvant) throw fetchError ?? new Error("Match introuvable");

  const refusCycle = raisonActionMatch(matchAvant, "contre_proposition", proposePar);
  if (refusCycle) throw new Error(refusCycle);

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
    const erreurAbandon = scoreErreurAbandon(scoreSaisi, formatJeu);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    const vainqueurAbandonId = vainqueurAbandon(abandonParId, matchAvant.joueur1_id, matchAvant.joueur2_id);
    if (!vainqueurAbandonId) throw new Error("Précisez qui a abandonné : ce joueur doit participer au match.");
    vainqueurId = vainqueurAbandonId;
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

  const { error } = await supabase.rpc("proposer_score_match", {
    p_match_id: matchId,
    p_acteur_id: proposePar,
    p_score_propose: scoreStocke,
    p_abandon_par_id: abandonParId ?? null,
    p_date_jouee: dateJouee ?? null,
    p_message_score: messagePropre,
    p_format_jeu: formatStocke,
    p_remplacer_format: Boolean(matchAvant.tournament_id),
    p_contre_proposition: true,
    p_score_attendu: matchAvant.score_propose,
    p_propose_par_attendu: matchAvant.propose_par_id,
  });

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
 * résultat de son propre tournoi). Réutilise applyEloAndClose : la RPC
 * service-role `close_match_with_elo` vérifie l'organisateur, écrit le nouveau
 * score et clôture les deux profils ELO dans la même transaction (depuis 1.13.2).
 * L'organisateur n'étant pas nécessairement un joueur, il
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

  const { data: match, error } = await supabase.from("matches").select(COLONNES_MATCH_PUBLIC).eq("id", matchId).single();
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
  const refusCycle = raisonActionMatch(
    { ...match, organisateur_id: tournoi.organisateur_id },
    "saisie_organisateur",
    userId
  );
  if (refusCycle) throw new Error(refusCycle);

  const scoreSaisi = canoniserScore(score);
  const formatJeu = await formatPourSaisie(supabase, match.tournament_id, null, troisiemeSetSuperTieBreak);
  const formatStocke = formatStockeTournoi(troisiemeSetSuperTieBreak, scoreSaisi, Boolean(abandonParId));

  let vainqueurId: string;
  if (abandonParId) {
    const erreurAbandon = scoreErreurAbandon(scoreSaisi, formatJeu);
    if (erreurAbandon) throw new Error(erreurAbandon);
    if (scoreErreur(scoreSaisi, formatJeu) === null) {
      throw new Error("Un score complet (2 sets gagnants) ne peut pas être associé à un abandon.");
    }
    const vainqueurAbandonId = vainqueurAbandon(abandonParId, match.joueur1_id, match.joueur2_id);
    if (!vainqueurAbandonId) throw new Error("Précisez qui a abandonné : ce joueur doit participer au match.");
    vainqueurId = vainqueurAbandonId;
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

  await applyEloAndClose(matchId, match.joueur1_id, match.joueur2_id, vainqueurId, "valide", supabase, false, {
    acteurId: userId,
    scoreAttendu: match.score_propose,
    scoreNouveau: {
      score_propose: scoreStocke,
      propose_par_id: vainqueurId,
      abandon_par_id: abandonParId ?? null,
      date_jouee: dateJouee ?? null,
      message_score: messagePropre,
      format_jeu: formatStocke,
    },
  });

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
    .select("joueur1_id, joueur2_id, propose_par_id, pool_id, tournament_id, statut, score_propose")
    .eq("id", matchId)
    .single();
  if (fetchError || !match) throw fetchError ?? new Error("Match introuvable");

  const refusCycle = raisonActionMatch(match, "litige", userId);
  if (refusCycle) throw new Error(refusCycle);

  // La RPC revérifie dans sa transaction le statut et l'adversaire du
  // proposant : une validation concurrente ne peut pas être annulée après coup.
  const { error } = await supabase.rpc("mettre_match_en_litige", {
    p_match_id: matchId,
    p_acteur_id: userId,
  });
  if (error) throw error;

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

  const { error } = await supabase.rpc("annuler_defi_accepte", {
    p_match_id: matchId,
    p_acteur_id: userId,
  });
  if (error) throw error;

  await notifierAdversaire(
    autreId,
    userId,
    (nom) => `${nom} a annulé le défi`,
    (nom) =>
      `<strong>${nom}</strong> a annulé le défi accepté entre vous. Le match est retiré de vos rencontres en cours : vous pouvez vous défier à nouveau.`,
    { href: `${(await siteOrigin())}/challenges`, label: "Voir mes défis" }
  );
}

type ScoreNouveauCloture = {
  score_propose: string;
  propose_par_id: string;
  abandon_par_id: string | null;
  date_jouee: string | null;
  message_score: string | null;
  format_jeu: FormatJeu | null;
};

type OptionsClotureMatch = {
  /** null uniquement pour la validation automatique du batch. */
  acteurId: string | null;
  /** Score lu avant le calcul : toute contre-proposition concurrente annule la tentative. */
  scoreAttendu: string | null;
  /** Saisie organisateur à écrire dans la même transaction que la clôture. */
  scoreNouveau?: ScoreNouveauCloture | null;
};

function messageErreurInconnue(erreur: unknown): string {
  if (erreur instanceof Error) return erreur.message;
  if (erreur && typeof erreur === "object" && "message" in erreur) {
    return String((erreur as { message: unknown }).message);
  }
  return String(erreur);
}

/**
 * Clôture atomique du match et des DEUX profils ELO via close_match_with_elo.
 * L'ancienne suite apply_elo_update ×2 puis close_match_with_result laissait
 * une transaction à moitié appliquée et acceptait des cotes fournies par un
 * appelant navigateur. Ici seule la RPC service-role écrit ; elle revérifie
 * l'acteur, le score attendu, le délai auto et les anciennes valeurs ELO.
 * Une course sur un joueur commun est reprise au maximum deux fois avec des
 * lectures neuves, jamais en réutilisant un calcul obsolète.
 */
async function applyEloAndClose(
  matchId: string,
  joueur1Id: string,
  joueur2Id: string,
  vainqueurId: string,
  statutFinal: "valide" | "valide_auto",
  supabase: AnySupabaseClient | undefined,
  dryRun: boolean,
  options: OptionsClotureMatch
) {
  const client = supabase ?? (await createClient());
  if (vainqueurId !== joueur1Id && vainqueurId !== joueur2Id) {
    throw new Error("Le vainqueur doit être un des deux joueurs du match.");
  }
  if (statutFinal === "valide_auto" && options.acteurId !== null) {
    throw new Error("La validation automatique ne peut pas avoir d'acteur utilisateur.");
  }
  if (statutFinal === "valide" && !options.acteurId) {
    throw new Error("La validation manuelle exige un acteur authentifié.");
  }

  let derniereErreur: unknown = null;
  for (let tentative = 0; tentative < 3; tentative++) {
    const { data: matchActuel, error: matchError } = await client
      .from("matches")
      .select("joueur1_id, joueur2_id, statut, score_propose, propose_par_id, updated_at")
      .eq("id", matchId)
      .single();
    if (matchError || !matchActuel) throw matchError ?? new Error("Match introuvable");
    if (matchActuel.joueur1_id !== joueur1Id || matchActuel.joueur2_id !== joueur2Id) {
      throw new Error("Les joueurs du match ont changé : clôture refusée.");
    }
    if (["valide", "valide_auto", "annule", "litige"].includes(matchActuel.statut)) {
      throw new Error("Ce match est déjà clôturé ou en litige.");
    }
    if (matchActuel.statut !== "en_attente" && matchActuel.statut !== "contre_proposition") {
      throw new Error("Ce match ne peut pas être validé dans son état actuel.");
    }
    if ((matchActuel.score_propose ?? null) !== options.scoreAttendu) {
      derniereErreur = new Error("SCORE_CONCURRENT_MODIFICATION");
      continue;
    }
    if (!options.scoreNouveau && !matchActuel.score_propose) {
      throw new Error("Aucun score à valider.");
    }

    const [{ data: profil1, error: erreurProfil1 }, { data: profil2, error: erreurProfil2 }] =
      await Promise.all([
        client.from("sport_profiles").select("*").eq("user_id", joueur1Id).eq("sport", "tennis").single(),
        client.from("sport_profiles").select("*").eq("user_id", joueur2Id).eq("sport", "tennis").single(),
      ]);
    if (erreurProfil1) throw erreurProfil1;
    if (erreurProfil2) throw erreurProfil2;
    if (!profil1 || !profil2) throw new Error("Profils sportifs introuvables");

    const result = computeNewRatings(
      profil1.elo_rating,
      profil2.elo_rating,
      vainqueurId === joueur1Id ? 1 : 0,
      profil1.nb_matchs_joues,
      profil2.nb_matchs_joues
    );

    if (dryRun) {
      console.log(
        `[batch:dry-run] validerait le match ${matchId} (${statutFinal}) — vainqueur ${vainqueurId} — ELO ${profil1.elo_rating}->${result.newRatingA} / ${profil2.elo_rating}->${result.newRatingB}`
      );
      return;
    }

    const admin = createAdminClient();
    const { error: closeError } = await admin.rpc("close_match_with_elo", {
      p_match_id: matchId,
      p_vainqueur_id: vainqueurId,
      p_statut: statutFinal,
      p_acteur_id: options.acteurId,
      p_score_attendu: options.scoreAttendu,
      p_score_nouveau: options.scoreNouveau ?? null,
      p_resultats: [
        {
          profile_id: profil1.id,
          elo_avant: profil1.elo_rating,
          nb_matchs_avant: profil1.nb_matchs_joues,
          new_elo: result.newRatingA,
        },
        {
          profile_id: profil2.id,
          elo_avant: profil2.elo_rating,
          nb_matchs_avant: profil2.nb_matchs_joues,
          new_elo: result.newRatingB,
        },
      ],
    });

    if (closeError) {
      derniereErreur = closeError;
      const message = messageErreurInconnue(closeError);
      if (
        tentative < 2 &&
        (message.includes("ELO_CONCURRENT_MODIFICATION") || message.includes("SCORE_CONCURRENT_MODIFICATION"))
      ) {
        continue;
      }
      throw closeError;
    }

    // Le match et l'ELO sont commités. Les actions de projection ci-dessous
    // ne doivent jamais faire croire à l'appelant que la clôture a échoué ;
    // les batches quotidiens rattrapent leurs éventuels échecs.
    const { data: matchTermine } = await admin
      .from("matches")
      .select("tournament_id, round, pool_id")
      .eq("id", matchId)
      .single();
    if (matchTermine?.tournament_id && matchTermine.round !== null) {
      try {
        const { error } = await admin.rpc("advance_tournament_bracket", { p_match_id: matchId });
        if (error) throw error;
      } catch (err) {
        console.error(`[tournoi] progression du tableau après ${matchId} échouée :`, err);
      }
    }
    for (const joueurId of [joueur1Id, joueur2Id]) {
      try {
        await awardTrophies(joueurId, admin);
      } catch (err) {
        console.error(`[trophées] recalcul pour ${joueurId} échoué :`, err);
      }
    }
    if (matchTermine?.pool_id) {
      try {
        await cloturerPouleSiTerminee(matchTermine.pool_id, admin, false);
      } catch (err) {
        console.error(`[poule] clôture de la poule ${matchTermine.pool_id} échouée :`, err);
      }
    }
    return;
  }

  throw derniereErreur ?? new Error("Clôture impossible après plusieurs tentatives concurrentes.");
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
