import Link from "next/link";
import { createClient, utilisateurCourant } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  COLONNES_TOURNOI_PUBLIC,
  autoGenerateIfDeadlinePassed,
  cancelEmailInvite,
  confirmRegistration,
  declineInvite,
  deleteTournament,
  generateMatches,
  getInvitationLink,
  inviteByEmail,
  inviteExistingPlayer,
  joinOpenTournament,
  joinViaLien,
  registerOrganizer,
  modifierPhaseFinale,
  removeParticipant,
  unregisterSelf,
  updateDateLimiteInscription,
  updateMaxParticipants,
  verifierCompatibiliteInscription,
} from "@/lib/tournaments";
import { qualifiePhaseFinale, seedBracket, seedPools, type BracketResult, type Pool } from "@/lib/tournament-seeding";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { facebookLiens, formatDate, formatElo, formatPeriode, libelleContact, nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { avecDistances } from "@/lib/distances";
import { Avatar } from "@/components/avatar";
import { libelleFormatJeu, scoreDuPointDeVue, type FormatJeu } from "@/lib/score";
import { libelleLieuTournoi, PHRASE_LIEU_MATCHS_TOURNOI, titreLieuTournoi } from "@/lib/lieu-tournoi";
import { phaseFinaleModifiable } from "@/lib/phase-finale";
import { verifierCompatibiliteTournoi } from "@/lib/matching-preferences";
import { PhaseFinaleChoix } from "@/components/phase-finale-choix";
import { TournamentPools } from "@/components/tournament-pools";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { TournamentBracket } from "@/components/tournament-bracket";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { TournamentGeneratePanel } from "@/components/tournament-generate-panel";
import { TournamentInvitePanel } from "@/components/tournament-invite-panel";
import { InvitationLinkBox } from "@/components/invitation-link-box";
import { ScoreEntryForm } from "@/components/score-entry-form";
import { saisirScoreOrganisateur } from "@/lib/matches";
import { DeleteTournamentButton } from "@/components/delete-tournament-button";
import { absoluteUrl, canonique } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { createPublicClient } from "@/lib/supabase/public";

export async function generateMetadata(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  // Client anonyme : le titre d'un tournoi ne dépend pas du visiteur, et la
  // RLS de `tournaments` autorise la lecture publique.
  const { data: tournoi } = await createPublicClient()
    .from("tournaments")
    .select("nom, format, type, mixite")
    .eq("id", params.id)
    .maybeSingle();

  if (!tournoi) return { title: "Tournoi introuvable", robots: { index: false, follow: false } };

  const format = tournoi.format === "poule" ? "poules" : "élimination directe";
  return {
    ...canonique(`/tournaments/${params.id}`),
    title: tournoi.nom,
    description: `${tournoi.nom} — tournoi de tennis amateur en ${format} sur Openranking : participants, tableau et résultats.`,
    // Un tournoi privé ne doit pas être exposé aux moteurs, même si la RLS
    // laisse lire sa fiche.
    ...(tournoi.type === "ouvert" ? {} : { robots: { index: false, follow: false } }),
  };
}

async function rejoindreOuvert(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  try {
    await joinOpenTournament(tournamentId, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de rejoindre ce tournoi.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
}

/** Rejoindre via un lien d'invitation valide (canal "lien") — cliquer sur ce
 * bouton EST l'acceptation, contrairement aux invitations envoyées par
 * l'organisateur (canal "joueur"/"email") qui passent par un statut "invite"
 * intermédiaire à confirmer ensuite. Fonctionne aussi bien pour un tournoi
 * privé (pas de self-join sinon) que pour un tournoi ouvert (alternative à
 * rejoindreOuvert, même résultat). La page revérifie le jeton via
 * `resoudre_lien_invitation_tournoi` avant d'afficher ce bouton, et l'action
 * revérifie une seconde fois via `join_via_lien` — ne jamais faire confiance
 * au paramètre `join` brut.
 */
async function rejoindreViaLien(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const token = String(formData.get("join_token") ?? "");
  try {
    await verifierCompatibiliteInscription(supabase, tournamentId, user.id);
    // Le token est revérifié côté serveur par join_via_lien (security definer) :
    // l'upsert direct précédent permettait de rejoindre n'importe quel tournoi
    // privé sans lien valide (faille H3).
    await joinViaLien(tournamentId, token);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de rejoindre ce tournoi.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
  redirect(`/tournaments/${tournamentId}`);
}

async function validerInscription(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  try {
    await confirmRegistration(tournamentId, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de confirmer l'inscription.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function declinerInvitation(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  await declineInvite(tournamentId, user.id);
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function seDesinscrire(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  await unregisterSelf(tournamentId, user.id);
  revalidatePath(`/tournaments/${tournamentId}`);
}

/** L'organisateur s'inscrit à son propre tournoi — jusqu'ici impossible
 * (exclu du panneau d'invitation, pas d'auto-inscription pour un tournoi
 * privé). Statut "inscrit" direct, cf. registerOrganizer. */
async function inscrireOrganisateur(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  try {
    await registerOrganizer(tournamentId, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de vous inscrire à ce tournoi.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function modifierDateLimiteInscription(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const raw = String(formData.get("date_limite_inscription") || "");
  await updateDateLimiteInscription(tournamentId, raw || null);
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function retirerParticipant(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const userId = String(formData.get("user_id"));
  await removeParticipant(tournamentId, userId);
  revalidatePath(`/tournaments/${tournamentId}`);
}

/** Suppression du tournoi par l'organisateur — même pattern try/catch +
 * redirect `?erreur=` que supprimerMonCompte (src/app/profile/page.tsx) :
 * l'erreur "Non autorisé" de la RPC delete_tournament est une erreur métier
 * attendue (accès direct à l'URL sans être l'organisateur), pas un crash. */
async function supprimerLeTournoi(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));

  try {
    await deleteTournament(tournamentId, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible de supprimer le tournoi.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }

  revalidatePath("/tournaments");
  redirect("/tournaments");
}

async function inviterJoueurs(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));

  // Même logique fail-soft qu'à la création (cf. tournaments/new/page.tsx) :
  // une invitation individuelle qui échoue ne doit pas bloquer les autres.
  const echecsInvitations: string[] = [];
  const inviteUserIds = formData.getAll("invite_user_id").map(String).filter(Boolean);
  const inviteEmails = formData.getAll("invite_email").map(String).filter(Boolean);

  for (const userId of inviteUserIds) {
    try {
      await inviteExistingPlayer(tournamentId, userId);
    } catch {
      echecsInvitations.push(userId);
    }
  }
  for (const email of inviteEmails) {
    try {
      await inviteByEmail(tournamentId, user.id, email, `/tournaments/${tournamentId}`);
    } catch {
      echecsInvitations.push(email);
    }
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  const params = new URLSearchParams({ edit: "1" });
  if (echecsInvitations.length > 0) params.set("invite_echecs", echecsInvitations.join(","));
  redirect(`/tournaments/${tournamentId}?${params.toString()}`);
}

async function annulerInvitationEmail(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const inviteId = String(formData.get("invite_id"));
  await cancelEmailInvite(inviteId);
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function modifierMaxParticipants(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const raw = String(formData.get("max_participants") || "");
  await updateMaxParticipants(tournamentId, raw ? Number(raw) : null);
  revalidatePath(`/tournaments/${tournamentId}`);
}

async function changerPhaseFinale(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const phaseFinale = formData.get("phase_finale") === "1";
  try {
    await modifierPhaseFinale(tournamentId, user.id, phaseFinale);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error && typeof error.message === "string"
          ? error.message
          : "Impossible de modifier la phase finale.";
    redirect(`/tournaments/${tournamentId}?edit=1&erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
}

function messageTirage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Impossible de générer le tirage.";
}

async function genererMatchs(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const format = String(formData.get("format")) as "poule" | "elimination_directe";
  const poolsRaw = formData.get("pools");
  const bracketRaw = formData.get("bracket");
  const pools = poolsRaw ? (JSON.parse(String(poolsRaw)) as Pool[]) : undefined;
  const bracket = bracketRaw ? (JSON.parse(String(bracketRaw)) as BracketResult) : undefined;
  try {
    await generateMatches(tournamentId, format, pools, bracket);
  } catch (error) {
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(messageTirage(error))}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
  redirect(`/tournaments/${tournamentId}`);
}

/** « Générer les poules » / « Générer le tableau » : calcule le tirage
 * à partir des inscrits, puis revient sur la page où il est affiché. */
async function genererTirage(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  try {
    const { data: tournoi, error: tournoiError } = await supabase
      .from("tournaments")
      .select("format, pool_size, organisateur_id")
      .eq("id", tournamentId)
      .single();
    if (tournoiError) throw tournoiError;
    if (!tournoi || tournoi.organisateur_id !== user.id) {
      throw new Error("Seul l'organisateur peut générer le tirage.");
    }

    const { data: inscrits, error: inscritsError } = await supabase
      .from("tournament_participants")
      .select("user_id")
      .eq("tournament_id", tournamentId)
      .eq("statut", "inscrit");
    if (inscritsError) throw inscritsError;
    const ids = (inscrits ?? []).map((p) => p.user_id);
    const { data: profils, error: profilsError } =
      ids.length > 0
        ? await supabase.from("sport_profiles").select("user_id, elo_rating").eq("sport", "tennis").in("user_id", ids)
        : { data: [] as { user_id: string; elo_rating: number }[], error: null };
    if (profilsError) throw profilsError;
    const elo = new Map((profils ?? []).map((p) => [p.user_id, Number(p.elo_rating)]));
    const joueurs = ids.map((id) => ({ userId: id, elo: elo.get(id) ?? ELO_INITIAL_PAR_DEFAUT }));

    if (tournoi.format === "poule") {
      await generateMatches(tournamentId, "poule", seedPools(joueurs, tournoi.pool_size ?? 4));
    } else {
      await generateMatches(tournamentId, "elimination_directe", undefined, seedBracket(joueurs));
    }
  } catch (error) {
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(messageTirage(error))}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
  redirect(`/tournaments/${tournamentId}`);
}

/** L'organisateur saisit directement le résultat d'un match de son tournoi
 * — aucune validation par les joueurs n'est nécessaire dans ce cas (cf.
 * saisirScoreOrganisateur, autorisé par la RLS/RPC étendues à l'organisateur
 * du tournoi, migration 009_organizer_score_entry.sql). L'appelant est
 * vérifié explicitement (getUser + contrôle organisateur dans
 * saisirScoreOrganisateur) : ne pas se reposer uniquement sur la RLS/RPC. */
async function saisirScoreOrganisateurAction(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const tournamentId = String(formData.get("tournament_id"));
  const matchId = String(formData.get("match_id"));
  const score = String(formData.get("score") ?? "").trim();
  if (!score) return;
  const vainqueurId = formData.get("vainqueur_id");
  const abandonParId = formData.get("abandon_par_id");
  const dateJouee = formData.get("date_jouee");
  const messageJoueur = formData.get("message");
  try {
    await saisirScoreOrganisateur(
      matchId,
      score,
      vainqueurId ? String(vainqueurId) : null,
      abandonParId ? String(abandonParId) : null,
      user.id,
      dateJouee ? String(dateJouee) : null,
      messageJoueur ? String(messageJoueur) : null,
      formData.get("troisieme_set_super_tie_break") === "1"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible d'enregistrer le score.";
    redirect(`/tournaments/${tournamentId}?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/tournaments/${tournamentId}`);
}

export default async function TournamentDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string; invite_echecs?: string; created?: string; join?: string; erreur?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const user = await utilisateurCourant();

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select(COLONNES_TOURNOI_PUBLIC)
    .eq("id", params.id)
    .single();

  if (!tournoi) redirect("/tournaments");

  // Best-effort : ne fait rien tant que la date limite n'est pas dépassée,
  // que le tirage existe déjà, ou que le visiteur courant n'est pas
  // l'organisateur (seul autorisé par generate_tournament_matches) — cf.
  // src/lib/tournaments.ts pour le détail de ces conditions.
  await autoGenerateIfDeadlinePassed(tournoi.id);

  const isOrganisateur = user != null && tournoi.organisateur_id === user.id;
  const isEditMode = isOrganisateur && searchParams.edit === "1";
  // Lien d'inscription : public pour un tournoi ouvert, réservé à
  // l'organisateur pour un tournoi privé.
  const peutVoirLienInvitation = tournoi.type === "ouvert" || (tournoi.type === "prive" && isOrganisateur);

  const [
    { data: participantsData },
    { data: invitesEnAttente },
    { data: poolsData },
    { data: matchsData },
    lienInvitation,
  ] = await Promise.all([
    supabase
      .from("tournament_participants")
      .select("user_id, statut, pool_id, bracket_position, tete_de_serie, classement_poule")
      .eq("tournament_id", params.id),
    supabase
      .from("tournament_invites")
      .select("id, channel, invited_email, invited_user_id")
      .eq("tournament_id", params.id)
      .eq("statut", "en_attente"),
    supabase.from("tournament_pools").select("id, nom, ordre").eq("tournament_id", params.id).order("ordre", { ascending: true }),
    supabase
      .from("matches")
      .select(
        "id, pool_id, round, bracket_position, statut, score_propose, vainqueur_id, joueur1_id, joueur2_id, date_jouee, updated_at, format_jeu, abandon_par_id"
      )
      .eq("tournament_id", params.id),
    peutVoirLienInvitation ? getInvitationLink(tournoi.id) : Promise.resolve(null),
  ]);
  const participants = participantsData ?? [];
  const participantsActifs = participants.filter((p: any) => p.statut !== "retire");
  const matchs = matchsData ?? [];
  const hasMatches = matchs.length > 0;

  const userIds = participantsActifs.map((p: any) => p.user_id);
  const { data: profilsData } =
    userIds.length > 0
      ? await supabase.from("sport_profiles").select("user_id, elo_rating").eq("sport", "tennis").in("user_id", userIds)
      : { data: [] as { user_id: string; elo_rating: number }[] };
  const eloParUserId = new Map((profilsData ?? []).map((p: any) => [p.user_id, Number(p.elo_rating)]));

  // Joueurs OpenRanking pouvant encore être invités (ni déjà participant, ni
  // organisateur) — uniquement chargé quand le panneau d'invitation est
  // affiché (tournoi privé, en édition, inscriptions non verrouillées).
  const peutInviter = isOrganisateur && isEditMode && !hasMatches && tournoi.type === "prive";
  const participantUserIds = new Set(participantsActifs.map((p: any) => p.user_id));
  const { data: eligibleData } = peutInviter
    ? await supabase
        .from("sport_profiles")
        .select("user_id, elo_rating")
        .eq("sport", "tennis")
        .order("elo_rating", { ascending: false })
        .limit(100)
    : { data: [] as { user_id: string; elo_rating: number }[] };
  const eligibleData_ = (eligibleData ?? []).filter(
    (j: any) => j.user_id !== user!.id && !participantUserIds.has(j.user_id)
  );

  // Lecture publique du pseudo/nom (organisateur, participants, invités,
  // adversaires, joueurs invitables) via get_public_profiles : une jointure
  // imbriquée classique sur public.users renvoie null pour quiconque n'est
  // pas soi-même (RLS self-only), cf. supabase/schema.sql.
  const profils = await getPublicProfiles([
    tournoi.organisateur_id,
    ...participantsActifs.map((p: any) => p.user_id),
    ...(invitesEnAttente ?? []).map((inv: any) => inv.invited_user_id),
    ...matchs.flatMap((m: any) => [m.joueur1_id, m.joueur2_id]),
    ...eligibleData_.map((j: any) => j.user_id),
    user?.id,
  ]);
  // Masquer proactivement les actions incompatibles ; la RPC reste le
  // garde-fou bloquant en dernier recours.
  const monProfil = user ? profils.get(user.id) : undefined;
  const raisonIncompatibilite = user
    ? verifierCompatibiliteTournoi(
        tournoi.mixite,
        monProfil?.sexe ?? null,
        monProfil?.preference_mixite ?? "peu_importe"
      )
    : null;
  const moiIncompatible = Boolean(raisonIncompatibilite);

  const eligibleJoueurs = await avecDistances(eligibleData_
    .filter((j: any) => profils.has(j.user_id) && !profils.get(j.user_id)?.is_deleted)
    .filter((j: any) => {
      const profil = profils.get(j.user_id);
      return !verifierCompatibiliteTournoi(
        tournoi.mixite,
        profil?.sexe ?? null,
        profil?.preference_mixite ?? "peu_importe"
      );
    })
    .map((j: any) => ({
      userId: j.user_id,
      nom: nomAffiche(profils.get(j.user_id)),
      elo: Number(j.elo_rating),
      classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
      sexe: profils.get(j.user_id)?.sexe ?? null,
      preferenceMixite: profils.get(j.user_id)?.preference_mixite ?? "peu_importe",
      avatarUrl: profils.get(j.user_id)?.avatar_url ?? null,
    })));

  const moi = user ? participants.find((p: any) => p.user_id === user.id) : undefined;
  const estInvite = moi?.statut === "invite";

  // Un visiteur arrivé via /tournaments/join/[token] est redirigé ici avec
  // ?join=<token> : la RPC revérifie le token sans exposer la colonne secrète,
  // y compris si le lien a été régénéré entre-temps.
  const { data: tournoiViaLien, error: erreurLien } = searchParams.join
    ? await supabase.rpc("resoudre_lien_invitation_tournoi", { p_token: String(searchParams.join) })
    : { data: null, error: null };
  if (erreurLien) throw erreurLien;
  const viaLienValide = Boolean(searchParams.join) && tournoiViaLien === tournoi.id;
  const peutRejoindreViaLien = viaLienValide && (!moi || moi.statut === "retire");

  const confirmedForDraw = participantsActifs
    .filter((p: any) => p.statut === "inscrit")
    .map((p: any) => ({
      userId: p.user_id,
      nom: nomAffiche(profils.get(p.user_id)),
      elo: eloParUserId.get(p.user_id) ?? ELO_INITIAL_PAR_DEFAUT,
    }));

  const seuilGeneration = tournoi.format === "poule" ? tournoi.pool_size ?? 4 : 2;

  // Message + bouton affichés à la place du tableau/des poules tant qu'aucun
  // tirage n'a été généré — sans ça, la section disparaît purement et
  // simplement (bracketEntries/poolsAffichage vides), ce qui ne dit à
  // personne pourquoi ni ce qu'il faut attendre. Accord différent selon le
  // format ("le tableau" masculin singulier vs "les poules" féminin
  // pluriel).
  const assezDeParticipants = confirmedForDraw.length >= seuilGeneration;
  // Le panneau de génération (TournamentGeneratePanel, plus bas) n'est
  // conditionné qu'au seuil de participants, jamais à la date limite —
  // l'organisateur peut donc toujours lancer le tirage à la main dès que le
  // seuil est atteint, même si une date limite est configurée mais pas
  // encore passée.
  const peutGenererMaintenant = isOrganisateur && !isEditMode && !hasMatches && assezDeParticipants;

  const tirageMessage = (() => {
    const [sujet, futur, present, participe] =
      tournoi.format === "poule"
        ? ["Les poules", "seront générées", "sont générées", "n'ont pas encore été générées"]
        : ["Le tableau", "sera généré", "est généré", "n'a pas encore été généré"];

    if (!assezDeParticipants) {
      return `${sujet} ${futur} une fois au moins ${seuilGeneration} participants confirmés (${confirmedForDraw.length} pour l'instant).`;
    }
    if (tournoi.date_limite_inscription) {
      const aujourdhui = new Date().toISOString().slice(0, 10);
      if (aujourdhui > tournoi.date_limite_inscription) {
        return `${sujet} ${present} automatiquement — la date limite d'inscription est passée, il ne reste qu'à attendre la prochaine visite de l'organisateur sur cette page.`;
      }
      return isOrganisateur
        ? `${sujet} ${futur} automatiquement après le ${formatDate(tournoi.date_limite_inscription)} (date limite d'inscription), ou vous pouvez le lancer dès maintenant :`
        : `${sujet} ${futur} automatiquement après le ${formatDate(tournoi.date_limite_inscription)} (date limite d'inscription).`;
    }
    if (isOrganisateur) return null;
    return `${sujet} ${participe} par l'organisateur.`;
  })();

  const tirageBoutonLabel = tournoi.format === "poule" ? "Générer les poules" : "Générer le tableau";

  const matchsJoues = matchs.filter((m: any) => m.statut === "valide" || m.statut === "valide_auto");
  const matchsAVenir = matchs.filter((m: any) => m.statut !== "valide" && m.statut !== "valide_auto" && m.statut !== "annule");

  const estInscrit = moi?.statut === "inscrit";
  const aDejaJoue =
    user != null && matchsJoues.some((m: any) => m.joueur1_id === user.id || m.joueur2_id === user.id);
  const peutSeDesinscrire = estInscrit && !aDejaJoue;

  const poolsAffichage = (poolsData ?? []).map((pool: any) => ({
    id: pool.id,
    nom: pool.nom,
    participants: participantsActifs
      .filter((p: any) => p.pool_id === pool.id)
      .map((p: any) => ({
        userId: p.user_id,
        nom: nomAffiche(profils.get(p.user_id)),
        elo: eloParUserId.get(p.user_id) ?? ELO_INITIAL_PAR_DEFAUT,
        classementFederal: profils.get(p.user_id)?.classement_federal ?? null,
        classementPoule: p.classement_poule ?? null,
      })),
  }));
  // Tournoi en poules terminé = chaque poule a son classement final persisté
  // (cloturer_poule_si_terminee), donc plus aucun match à jouer nulle part.
  const poulesTerminees =
    poolsAffichage.length > 0 &&
    poolsAffichage.every(
      (pool) => pool.participants.length > 0 && pool.participants.every((p) => p.classementPoule !== null)
    );
  const poolMatchesAffichage = matchs
    .filter((m: any) => m.pool_id !== null)
    .map((m: any) => ({
      id: m.id,
      poolId: m.pool_id,
      joueur1Id: m.joueur1_id,
      joueur2Id: m.joueur2_id,
      statut: m.statut,
      vainqueurId: m.vainqueur_id,
      scorePropose: m.score_propose ?? null,
    }));

  const bracketEntries = participantsActifs
    .filter((p: any) => p.bracket_position !== null)
    .map((p: any) => ({
      userId: p.user_id,
      nom: nomAffiche(profils.get(p.user_id)),
      elo: eloParUserId.get(p.user_id) ?? ELO_INITIAL_PAR_DEFAUT,
      classementFederal: profils.get(p.user_id)?.classement_federal ?? null,
      bracketPosition: p.bracket_position,
      teteDeSerie: p.tete_de_serie,
    }));
  const bracketMatches = matchs
    .filter((m: any) => m.round !== null)
    .map((m: any) => ({
      id: m.id,
      round: m.round,
      bracketPosition: m.bracket_position,
      joueur1Id: m.joueur1_id,
      joueur2Id: m.joueur2_id,
      joueur1Nom: nomAffiche(profils.get(m.joueur1_id)),
      joueur2Nom: nomAffiche(profils.get(m.joueur2_id)),
      statut: m.statut,
      vainqueurId: m.vainqueur_id,
      // Toujours affiché du point de vue du vainqueur (cf. AGENTS.md,
      // convention 2026-07-30), quel que soit qui consulte le tableau.
      scorePropose: m.vainqueur_id ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === m.vainqueur_id) : m.score_propose,
      superTieBreakTiers:
        m.format_jeu === "deux_sets_gagnants_super_tie_break" &&
        tournoi.format_jeu !== "deux_sets_gagnants_super_tie_break",
    }));

  const pouleEstSoldee = (pool: (typeof poolsAffichage)[number]) => {
    const matchsPoule = poolMatchesAffichage.filter((m) => m.poolId === pool.id);
    if (matchsPoule.length === 0) return false;
    const terminal = (statut: string) => statut === "valide" || statut === "valide_auto" || statut === "annule";
    if (!matchsPoule.every((m) => terminal(m.statut))) return false;
    const aUnValide = matchsPoule.some((m) => m.statut === "valide" || m.statut === "valide_auto");
    if (!aUnValide) return true;
    return pool.participants.length > 0 && pool.participants.every((p) => p.classementPoule != null);
  };
  const poulesSoldees = poolsAffichage.length > 0 && poolsAffichage.every(pouleEstSoldee);
  const phaseFinaleEncoreModifiable =
    tournoi.format === "poule" &&
    phaseFinaleModifiable(
      (poolsData ?? []).map((pool: { id: string }) => ({ id: pool.id })),
      matchs.map((m: { pool_id: string | null; statut: string; round: number | null }) => ({
        poolId: m.pool_id,
        statut: m.statut,
        round: m.round,
      }))
    );
  const qualifiesPhase = tournoi.phase_finale
    ? qualifiePhaseFinale(
        poolsAffichage.flatMap((pool) =>
          pool.participants
            .filter((p) => p.classementPoule != null)
            .map((p) => ({ userId: p.userId, poolId: pool.id, rang: p.classementPoule as number }))
        )
      )
    : [];
  const phaseFinaleSansTableau =
    Boolean(tournoi.phase_finale) && poulesSoldees && bracketEntries.length === 0 && qualifiesPhase.length < 2;
  const tourFinal = bracketMatches.reduce((max, m) => Math.max(max, m.round), 0);
  const finaleTerminee =
    tourFinal > 0 &&
    bracketMatches
      .filter((m) => m.round === tourFinal)
      .every((m) => m.statut === "valide" || m.statut === "valide_auto");
  const vainqueurFinal = finaleTerminee
    ? bracketMatches.find((m) => m.round === tourFinal && m.vainqueurId)?.vainqueurId ?? null
    : null;

  const lieuLibelle = libelleLieuTournoi({
    ancre: tournoi.lieu_ancre,
    club: tournoi.lieu_club,
    commune: tournoi.commune,
  });
  const lieuTitre = titreLieuTournoi(tournoi.lieu_ancre);

  return (
    <div className="page page--narrow">
      {/* Un tournoi privé n'est pas exposé aux moteurs (cf. generateMetadata) :
          inutile de le décrire en données structurées. */}
      {tournoi.type === "ouvert" && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "SportsEvent",
            name: tournoi.nom,
            url: absoluteUrl(`/tournaments/${params.id}`),
            sport: "Tennis",
            eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
            organizer: { "@type": "Person", name: nomAffiche(profils.get(tournoi.organisateur_id)) },
            ...(tournoi.date_debut ? { startDate: tournoi.date_debut } : {}),
            ...(tournoi.date_fin ? { endDate: tournoi.date_fin } : {}),
            ...(tournoi.commune
              ? {
                  location: {
                    "@type": "Place",
                    name: tournoi.lieu_ancre === "club" && tournoi.lieu_club ? tournoi.lieu_club : tournoi.commune,
                    address: {
                      "@type": "PostalAddress",
                      addressLocality: tournoi.commune,
                      ...(tournoi.code_postal ? { postalCode: tournoi.code_postal } : {}),
                      addressCountry: "FR",
                    },
                  },
                }
              : {}),
          }}
        />
      )}
      <div className="page-head">
        <div>
          <h1 className="page-title">{tournoi.nom}</h1>
          <div className="page-head-meta">
            Organisé par{" "}
            <PlayerHoverCard userId={tournoi.organisateur_id}>{nomAffiche(profils.get(tournoi.organisateur_id))}</PlayerHoverCard>{" "}
            ·{" "}
            {tournoi.format === "poule" ? "Poule" : "Élimination directe"}
            {tournoi.phase_finale ? " · Phase finale" : ""} ·{" "}
            {tournoi.type === "ouvert" ? "Ouvert" : "Privé"} ·{" "}
            {tournoi.mixite === "mixte" ? "Mixte" : tournoi.mixite === "masculin" ? "Masculin" : "Féminin"} ·{" "}
            {libelleFormatJeu(tournoi.format_jeu)}
            {formatPeriode(tournoi.date_debut, tournoi.date_fin) && ` · ${formatPeriode(tournoi.date_debut, tournoi.date_fin)}`}
            {!hasMatches &&
              tournoi.date_limite_inscription &&
              ` · Inscriptions jusqu'au ${formatDate(tournoi.date_limite_inscription)}`}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/" className="pill pill--outline pill--sm">
            ← Accueil
          </Link>
          {isOrganisateur && (
            <Link href={isEditMode ? `/tournaments/${tournoi.id}` : `/tournaments/${tournoi.id}?edit=1`} className="pill pill--outline">
              {isEditMode ? "Terminer" : "Modifier"}
            </Link>
          )}
        </div>
      </div>

      {lieuLibelle && lieuTitre && (
        <p className="text-note" style={{ margin: "-8px 0 18px" }}>
          {lieuTitre} : {lieuLibelle}
          {tournoi.code_postal ? ` (${tournoi.code_postal})` : ""}. {PHRASE_LIEU_MATCHS_TOURNOI}
          {tournoi.lieu_ancre === "club" && tournoi.club_id ? (
            <>
              {" "}
              <Link href={`/clubs/${tournoi.club_id}`}>Voir la fiche du club →</Link>
            </>
          ) : null}
        </p>
      )}

      {searchParams.created === "1" && (
        <div className="card card--soft" style={{ marginBottom: 20 }}>
          <div className="list-heading">Tournoi créé avec succès !</div>
          <p className="text-note">Il ne reste plus qu&apos;à attendre que les joueurs confirment leur inscription.</p>
        </div>
      )}

      {searchParams.invite_echecs && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <div className="list-heading">Certaines invitations n&apos;ont pas pu être envoyées</div>
          <p className="text-note">
            {searchParams.invite_echecs.split(",").join(", ")} — vérifiez l&apos;adresse ou réessayez depuis le mode
            édition.
          </p>
        </div>
      )}

      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}

      {estInvite && (
        <div className="card card--soft" style={{ marginBottom: 20 }}>
          <div className="list-heading">Vous êtes invité à ce tournoi</div>
          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <form action={validerInscription}>
              <input type="hidden" name="tournament_id" value={tournoi.id} />
              <button className="pill pill--primary" type="submit">
                Valider mon inscription
              </button>
            </form>
            <form action={declinerInvitation}>
              <input type="hidden" name="tournament_id" value={tournoi.id} />
              <button className="pill pill--outline" type="submit">
                Décliner
              </button>
            </form>
          </div>
        </div>
      )}

      {!user && (tournoi.type === "ouvert" || viaLienValide) && (
        <Link
          href={`/signup?next=${encodeURIComponent(
            `/tournaments/${tournoi.id}${viaLienValide ? `?join=${searchParams.join}` : ""}`
          )}`}
          className="cta cta--primary"
          style={{ marginBottom: 20 }}
        >
          Rejoindre le tournoi
        </Link>
      )}
      {user && peutRejoindreViaLien && (
        <form action={rejoindreViaLien} style={{ marginBottom: 20 }}>
          <input type="hidden" name="tournament_id" value={tournoi.id} />
          <input type="hidden" name="join_token" value={String(searchParams.join ?? "")} />
          <button className="cta cta--primary" type="submit">
            Rejoindre le tournoi
          </button>
        </form>
      )}
      {user && !peutRejoindreViaLien && tournoi.type === "ouvert" && !moi && tournoi.inscriptions_ouvertes && (
        moiIncompatible ? (
          <p className="text-note" style={{ marginBottom: 20 }}>
            {raisonIncompatibilite}
          </p>
        ) : (
          <form action={rejoindreOuvert} style={{ marginBottom: 20 }}>
            <input type="hidden" name="tournament_id" value={tournoi.id} />
            <button className="cta cta--primary" type="submit">
              Rejoindre le tournoi
            </button>
          </form>
        )
      )}

      {isOrganisateur && !peutRejoindreViaLien && (!moi || moi.statut === "retire") && !hasMatches && (
        moiIncompatible ? (
          <p className="text-note" style={{ marginBottom: 20 }}>
            {raisonIncompatibilite}
          </p>
        ) : (
          <form action={inscrireOrganisateur} style={{ marginBottom: 20 }}>
            <input type="hidden" name="tournament_id" value={tournoi.id} />
            <button className="cta cta--primary" type="submit">
              S&apos;inscrire à mon tournoi
            </button>
          </form>
        )
      )}

      {peutSeDesinscrire && (
        <form action={seDesinscrire} style={{ marginBottom: 20 }}>
          <input type="hidden" name="tournament_id" value={tournoi.id} />
          <button className="pill pill--outline" type="submit">
            Se désinscrire
          </button>
        </form>
      )}

      {lienInvitation && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="list-heading">Lien d&apos;inscription</div>
          <InvitationLinkBox link={lienInvitation} />
          <p className="text-note">À envoyer vous-même par le canal de votre choix.</p>
        </div>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-head-row">
          <div className="list-heading">
            Participants ({participantsActifs.length}
            {tournoi.max_participants ? `/${tournoi.max_participants}` : ""})
          </div>
        </div>
        <div className="participant-list">
          {participantsActifs.map((p: any) => (
            <div key={p.user_id} className="participant-row">
              <Avatar url={profils.get(p.user_id)?.avatar_url} nom={nomAffiche(profils.get(p.user_id))} size={30} />
              <span>
                <PlayerHoverCard userId={p.user_id}>{nomAffiche(profils.get(p.user_id))}</PlayerHoverCard>
              </span>
              {p.statut === "inscrit" && <span className="badge badge--accent">Inscrit</span>}
              {p.statut === "invite" && <span className="badge badge--gray">En attente</span>}
              <span
                className="text-note"
                title={
                  profils.get(p.user_id)?.classement_federal
                    ? `Classement fédéral : ${profils.get(p.user_id)?.classement_federal}`
                    : undefined
                }
              >
                ELO {formatElo(eloParUserId.get(p.user_id) ?? ELO_INITIAL_PAR_DEFAUT)}
              </span>
              {profils.get(p.user_id)?.contact_prefere === "facebook"
                ? (() => {
                    const liens = facebookLiens(profils.get(p.user_id)?.facebook);
                    if (!liens) return null;
                    return (
                      <span className="text-note" style={{ display: "flex", gap: "0.5rem" }}>
                        <a href={liens.messenger} target="_blank" rel="noreferrer">
                          💬 Messenger
                        </a>
                        <a href={liens.profil} target="_blank" rel="noreferrer">
                          👤 Profil
                        </a>
                      </span>
                    );
                  })()
                : libelleContact(profils.get(p.user_id)) && (
                    <span className="text-note">{libelleContact(profils.get(p.user_id))}</span>
                  )}
              {p.tete_de_serie && <span className="badge badge--soft">TS</span>}
              {isEditMode && !hasMatches && p.user_id !== tournoi.organisateur_id && (
                <form action={retirerParticipant}>
                  <input type="hidden" name="tournament_id" value={tournoi.id} />
                  <input type="hidden" name="user_id" value={p.user_id} />
                  <button type="submit" className="pill pill--outline pill--sm">
                    Retirer
                  </button>
                </form>
              )}
            </div>
          ))}
          {participantsActifs.length === 0 && <p className="text-note">Aucun participant pour le moment.</p>}
        </div>
      </div>

      {isEditMode && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="list-heading">Édition</div>
          {phaseFinaleEncoreModifiable && (
            <PhaseFinaleChoix
              tournamentId={tournoi.id}
              phaseFinale={Boolean(tournoi.phase_finale)}
              action={changerPhaseFinale}
            />
          )}
          {tournoi.format === "poule" && !phaseFinaleEncoreModifiable && (
            <p className="text-note" style={{ marginTop: 8 }}>
              Les poules sont terminées. La phase finale ne peut plus être modifiée.
            </p>
          )}
          {hasMatches ? (
            <p className="text-note">
              Le tableau/les poules ont déjà été générés — les inscriptions sont verrouillées.
            </p>
          ) : (
            <>
              <form action={modifierMaxParticipants} className="field-row" style={{ marginTop: 8 }}>
                <input type="hidden" name="tournament_id" value={tournoi.id} />
                <label className="field">
                  <span>Nombre maximum d&apos;inscrits</span>
                  <input type="number" name="max_participants" min={2} defaultValue={tournoi.max_participants ?? ""} />
                </label>
                <button type="submit" className="pill pill--outline pill--sm">
                  Mettre à jour
                </button>
              </form>

              <form action={modifierDateLimiteInscription} className="field-row" style={{ marginTop: 8 }}>
                <input type="hidden" name="tournament_id" value={tournoi.id} />
                <label className="field">
                  <span>Date limite d&apos;inscription</span>
                  <input
                    type="date"
                    name="date_limite_inscription"
                    defaultValue={tournoi.date_limite_inscription ?? ""}
                  />
                </label>
                <button type="submit" className="pill pill--outline pill--sm">
                  Mettre à jour
                </button>
              </form>
              <p className="text-note">
                Passé ce jour, le tirage (poules ou tableau) et les premiers matchs sont générés automatiquement.
              </p>

              {(invitesEnAttente ?? []).length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div className="list-heading">Invitations en attente</div>
                  {(invitesEnAttente ?? []).map((inv: any) => (
                    <div key={inv.id} className="participant-row">
                      <span>
                        {inv.channel === "email" ? (
                          inv.invited_email
                        ) : (
                          <PlayerHoverCard userId={inv.invited_user_id}>
                            {nomAffiche(profils.get(inv.invited_user_id))}
                          </PlayerHoverCard>
                        )}
                      </span>
                      <span className="badge badge--gray">{inv.channel === "email" ? "Email" : "Joueur"}</span>
                      {inv.channel === "email" && (
                        <form action={annulerInvitationEmail}>
                          <input type="hidden" name="tournament_id" value={tournoi.id} />
                          <input type="hidden" name="invite_id" value={inv.id} />
                          <button type="submit" className="pill pill--outline pill--sm">
                            Annuler
                          </button>
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {tournoi.type === "prive" && (
                <div style={{ marginTop: 16 }}>
                  <div className="list-heading">Inviter des joueurs</div>
                  <TournamentInvitePanel
                    key={`${participantsActifs.length}-${(invitesEnAttente ?? []).length}`}
                    tournamentId={tournoi.id}
                    joueurs={eligibleJoueurs}
                    inviteAction={inviterJoueurs}
                  />
                </div>
              )}

              {confirmedForDraw.length >= seuilGeneration && (
                <div id="generation" style={{ marginTop: 16 }}>
                  <TournamentGeneratePanel
                    tournamentId={tournoi.id}
                    format={tournoi.format}
                    poolSize={tournoi.pool_size}
                    participants={confirmedForDraw}
                    generateAction={genererMatchs}
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {isEditMode && (
        <div className="card card--danger" style={{ marginBottom: 20 }}>
          <h2 className="section-title section-title--sm" style={{ color: "var(--down)", marginBottom: 8 }}>
            Zone dangereuse
          </h2>
          <p className="text-note" style={{ margin: "0 0 14px" }}>
            Supprime définitivement ce tournoi. Les participants inscrits en seront informés par
            email.
          </p>
          <DeleteTournamentButton tournamentId={tournoi.id} action={supprimerLeTournoi} />
        </div>
      )}

      {tournoi.format === "poule" && tournoi.phase_finale && finaleTerminee && vainqueurFinal && (
        <div className="card card--soft" style={{ marginBottom: 20 }}>
          <div className="list-heading">🏆 Tournoi terminé</div>
          <p style={{ margin: "6px 0 0" }}>
            Vainqueur :{" "}
            <strong>
              <PlayerHoverCard userId={vainqueurFinal}>
                {nomAffiche(profils.get(vainqueurFinal))}
              </PlayerHoverCard>
            </strong>
          </p>
        </div>
      )}

      {tournoi.format === "poule" && !tournoi.phase_finale && poulesTerminees && (
        <div className="card card--soft" style={{ marginBottom: 20 }}>
          <div className="list-heading">🏆 Tournoi terminé — tous les matchs ont été joués</div>
          {poolsAffichage.map((pool) => {
            const vainqueur = pool.participants.find((p) => p.classementPoule === 1);
            if (!vainqueur) return null;
            return (
              <p key={pool.id} style={{ margin: "6px 0 0" }}>
                {poolsAffichage.length > 1 && <span className="text-note">{pool.nom} — </span>}
                Vainqueur :{" "}
                <strong>
                  <PlayerHoverCard userId={vainqueur.userId}>{vainqueur.nom}</PlayerHoverCard>
                </strong>
              </p>
            );
          })}
          <p className="text-note" style={{ margin: "8px 0 0" }}>
            Le classement final de chaque poule est affiché ci-dessous.
          </p>
        </div>
      )}

      {tournoi.format === "poule" && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="list-heading">Poules</div>
          {tournoi.phase_finale && bracketEntries.length === 0 && !phaseFinaleSansTableau && (
            <p className="text-note" style={{ marginTop: 0 }}>
              Les 2 premiers de chaque poule sont qualifiés pour un tableau à élimination directe. Une poule de 3
              joueurs ou moins n&apos;envoie que son 1er.
            </p>
          )}
          {poolsAffichage.length > 0 ? (
            <TournamentPools pools={poolsAffichage} matches={poolMatchesAffichage} phaseFinale={Boolean(tournoi.phase_finale)} />
          ) : (
            <>
              {tirageMessage && <p className="text-note">{tirageMessage}</p>}
              {peutGenererMaintenant && (
                <form action={genererTirage} style={{ marginTop: 8 }}>
                  <input type="hidden" name="tournament_id" value={tournoi.id} />
                  <ConfirmSubmitButton label={tirageBoutonLabel} pendingLabel="Génération…" className="pill pill--primary" />
                </form>
              )}
            </>
          )}
        </div>
      )}

      {tournoi.format === "poule" && tournoi.phase_finale && (bracketEntries.length > 0 || phaseFinaleSansTableau) && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="list-heading">Phase finale</div>
          {bracketEntries.length > 0 ? (
            <TournamentBracket entries={bracketEntries} matches={bracketMatches} />
          ) : (
            <p className="text-note" style={{ margin: "8px 0 0" }}>
              {qualifiesPhase.length === 1 ? (
                <>
                  Les poules sont terminées. Seul{" "}
                  <PlayerHoverCard userId={qualifiesPhase[0].userId}>
                    {poolsAffichage.flatMap((pool) => pool.participants).find((p) => p.userId === qualifiesPhase[0].userId)
                      ?.nom ?? "ce joueur"}
                  </PlayerHoverCard>{" "}
                  est qualifié : il n&apos;y a pas de tableau à jouer.
                </>
              ) : (
                "Les poules sont terminées. Moins de deux joueurs sont qualifiés, la phase finale n'a pas lieu."
              )}
            </p>
          )}
        </div>
      )}

      {tournoi.format === "elimination_directe" && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="list-heading">Tableau</div>
          {bracketEntries.length > 0 ? (
            <TournamentBracket entries={bracketEntries} matches={bracketMatches} />
          ) : (
            <>
              {tirageMessage && <p className="text-note">{tirageMessage}</p>}
              {peutGenererMaintenant && (
                <form action={genererTirage} style={{ marginTop: 8 }}>
                  <input type="hidden" name="tournament_id" value={tournoi.id} />
                  <ConfirmSubmitButton label={tirageBoutonLabel} pendingLabel="Génération…" className="pill pill--primary" />
                </form>
              )}
            </>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="list-heading">Matchs à venir</div>
        <div className="pool-rows">
          {matchsAVenir.length === 0 && <p className="text-note">Aucun match à venir.</p>}
          {matchsAVenir.map((m: any) => {
            const nom1 = nomAffiche(profils.get(m.joueur1_id));
            const nom2 = nomAffiche(profils.get(m.joueur2_id));
            return (
              <div key={m.id} className="pool-row pool-row--tbd" style={{ flexDirection: "column", alignItems: "stretch" }}>
                <div className="card-head-row">
                  <span>
                    <PlayerHoverCard userId={m.joueur1_id}>{nom1}</PlayerHoverCard> vs{" "}
                    <PlayerHoverCard userId={m.joueur2_id}>{nom2}</PlayerHoverCard>
                  </span>
                  <span className="when">à planifier</span>
                </div>
                {isOrganisateur && (
                  <div style={{ marginTop: 10 }}>
                    <ScoreEntryForm
                      matchId={m.id}
                      action={saisirScoreOrganisateurAction}
                      joueur1={{ id: m.joueur1_id, nom: nom1 }}
                      joueur2={{ id: m.joueur2_id, nom: nom2 }}
                      submitLabel="Saisir le score"
                      hiddenFields={{ tournament_id: tournoi.id }}
                      formatJeu={tournoi.format_jeu}
                      exceptionSuperTieBreak={tournoi.format_jeu === "deux_sets_gagnants"}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h2 className="list-heading">Matchs joués</h2>
        <div className="section-gap">
          {matchsJoues.length === 0 && <p className="text-note">Aucun match joué pour le moment.</p>}
          {matchsJoues.map((m: any) => {
            const vainqueurId = m.vainqueur_id as string | null;
            const perdantId = vainqueurId === m.joueur1_id ? m.joueur2_id : vainqueurId === m.joueur2_id ? m.joueur1_id : null;
            const scoreAffiche = vainqueurId
              ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === vainqueurId)
              : m.score_propose;
            const formatMatch = (m.format_jeu ?? tournoi.format_jeu) as FormatJeu;
            return (
              <div key={m.id} className="card recent-match-card">
                <div className="card-head-row">
                  <div className="sent-name">
                    {vainqueurId && perdantId ? (
                      <>
                        <PlayerHoverCard userId={vainqueurId}>{nomAffiche(profils.get(vainqueurId))}</PlayerHoverCard>
                        {" vs "}
                        <PlayerHoverCard userId={perdantId}>{nomAffiche(profils.get(perdantId))}</PlayerHoverCard>
                      </>
                    ) : (
                      <>
                        <PlayerHoverCard userId={m.joueur1_id}>{nomAffiche(profils.get(m.joueur1_id))}</PlayerHoverCard>
                        {" vs "}
                        <PlayerHoverCard userId={m.joueur2_id}>{nomAffiche(profils.get(m.joueur2_id))}</PlayerHoverCard>
                      </>
                    )}
                  </div>
                </div>
                <div className="sent-meta">
                  <span className="score-nowrap">{scoreAffiche}</span>
                  {m.abandon_par_id ? " par abandon" : ""}
                  {" · "}
                  {formatDate(m.date_jouee ?? m.updated_at)}
                  {" · "}
                  {libelleFormatJeu(formatMatch)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
