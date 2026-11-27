import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { emailInviteErreur, normaliserEmailInvite } from "@/lib/invite-email";
import { envoyerEmailInvitationTournoi, insererInvitation } from "@/lib/invitations";
import { createAdminClient } from "@/lib/supabase/admin";
import { seedBracket, seedPools, type BracketResult, type Pool, type SeedablePlayer } from "@/lib/tournament-seeding";
import { siteOrigin } from "@/lib/site";
import { echapperHtml, emailTemplate, findUserByEmail, notifierJoueur, sendPlayerEmail } from "@/lib/email";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { getPublicProfiles, type PublicProfile } from "@/lib/public-profiles";
import { verifierCompatibiliteTournoi } from "@/lib/matching-preferences";
import { MESSAGE_PROFIL_INCOMPLET_TIERS, raisonProfilIncomplet } from "@/lib/profil-complet";
import { cloturerPouleSiTerminee } from "@/lib/pools";
import { phaseFinaleModifiable } from "@/lib/phase-finale";
import { FORMAT_JEU_PAR_DEFAUT, type FormatJeu } from "@/lib/score";
import { formatDate, nomAffiche } from "@/lib/format";
import { lireDelaiSansMatchMois, matchCompteCommeJoue } from "@/lib/inactivite";

export * from "@/lib/tournament-seeding";

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/** Vérifie que le sexe du joueur correspond à la mixité du tournoi (fixée à
 * sa création, cf. `mixite` sur `tournaments`) avant toute inscription ou
 * invitation — appelé par joinOpenTournament, confirmRegistration,
 * registerOrganizer et inviteExistingPlayer. Lève directement l'erreur
 * plutôt que de renvoyer un booléen : chaque appelant se contente de la
 * laisser remonter, même pattern que les autres gardes-fous de ce fichier. */
export async function verifierCompatibiliteInscription(
  supabase: AnySupabaseClient,
  tournamentId: string,
  userId: string,
  soi = true
) {
  const { data: tournoi } = await supabase.from("tournaments").select("mixite").eq("id", tournamentId).single();
  if (!tournoi) return; // tournoi introuvable : l'appelant lèvera sa propre erreur juste après

  const profils = await getPublicProfiles([userId]);
  const incomplet = raisonProfilIncomplet(profils.get(userId));
  if (incomplet) throw new Error(soi ? incomplet : MESSAGE_PROFIL_INCOMPLET_TIERS);
  const erreur = verifierCompatibiliteTournoi(tournoi.mixite, profils.get(userId)?.sexe ?? null);
  if (erreur) throw new Error(erreur);
}

/** Crée un tournoi. `lienInvitation`, si fourni, est le token pré-généré côté
 * assistant de création (étape "Invitations") plutôt que de laisser la
 * colonne utiliser son défaut aléatoire. */
export async function createTournament(params: {
  organisateurId: string;
  nom: string;
  type: "prive" | "ouvert";
  format: "poule" | "elimination_directe";
  poolSize: number | null;
  mixite: "mixte" | "masculin" | "feminin";
  formatJeu?: FormatJeu;
  /** Tableau à élimination directe après les poules. Ignoré hors format poule.
   *  Omis, le défaut produit est true (élimination directe). */
  phaseFinale?: boolean;
  dateDebut: string | null;
  dateFin: string | null;
  dateLimiteInscription: string | null;
  maxParticipants: number | null;
  lienInvitation?: string;
}) {
  const supabase = (await createClient());
  const { data, error } = await supabase
    .from("tournaments")
    .insert({
      nom: params.nom,
      organisateur_id: params.organisateurId,
      sport: "tennis",
      type: params.type,
      format: params.format,
      pool_size: params.format === "poule" ? params.poolSize : null,
      mixite: params.mixite,
      format_jeu: params.formatJeu ?? FORMAT_JEU_PAR_DEFAUT,
      phase_finale: params.format === "poule" && (params.phaseFinale ?? true),
      date_debut: params.dateDebut,
      date_fin: params.dateFin,
      date_limite_inscription: params.dateLimiteInscription,
      max_participants: params.maxParticipants,
      ...(params.lienInvitation ? { lien_invitation: params.lienInvitation } : {}),
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/** Invite un joueur déjà inscrit sur openRanking — via la RPC security
 * definer invite_existing_player (l'organisateur écrit pour le compte d'un
 * tiers, hors de portée de la policy self-service). Contrairement à
 * inviteByEmail (nouveau joueur, email géré par Supabase Auth), cette
 * invitation-là n'était jusqu'ici visible qu'en interface — on notifie
 * désormais aussi le joueur invité par email. */
export async function inviteExistingPlayer(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  await verifierCompatibiliteInscription(supabase, tournamentId, userId, false);

  const { error } = await supabase.rpc("invite_existing_player", {
    p_tournament_id: tournamentId,
    p_user_id: userId,
  });
  if (error) throw error;

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("nom, organisateur_id")
    .eq("id", tournamentId)
    .single();
  const profils = await getPublicProfiles([tournoi?.organisateur_id]);
  const organisateurNom = nomAffiche(tournoi ? profils.get(tournoi.organisateur_id) : undefined);
  await notifierJoueur(userId, {
    sujet: `${organisateurNom} vous invite au tournoi ${tournoi?.nom ?? ""}`.trim(),
    titre: "Invitation à un tournoi",
    messageHtml: `<strong>${echapperHtml(organisateurNom)}</strong> vous invite à participer au tournoi <strong>${echapperHtml(tournoi?.nom)}</strong> sur Openranking.`,
    url: `${(await siteOrigin())}/tournaments/${tournamentId}`,
    cta: "Voir le tournoi",
  });
}

/** Invite par email un joueur non encore inscrit : jeton applicatif + mail
 * Resend (plus d'inviteUserByEmail, qui créait un compte Auth avant que la
 * personne se soit inscrite). Si l'adresse correspond déjà à un compte,
 * on bascule sur inviteExistingPlayer. `tournamentPath` est conservé pour
 * ne pas casser les call sites ; le CTA du mail pointe vers `/i/[token]`. */
export async function inviteByEmail(
  tournamentId: string,
  invitedById: string,
  email: string,
  _tournamentPath?: string
) {
  const erreurEmail = emailInviteErreur(email);
  if (erreurEmail) throw new Error(erreurEmail);
  const invitedEmail = normaliserEmailInvite(email);

  const existant = await findUserByEmail(invitedEmail);
  if (existant) {
    if (existant.is_deleted) throw new Error("Ce compte a été supprimé.");
    if (existant.id === invitedById) throw new Error("Vous ne pouvez pas vous inviter vous-même.");
    await inviteExistingPlayer(tournamentId, existant.id);
    return;
  }

  const supabase = (await createClient());
  const { error: insertError } = await supabase.from("tournament_invites").insert({
    tournament_id: tournamentId,
    invited_by_id: invitedById,
    channel: "email",
    invited_email: invitedEmail,
  });
  if (insertError) throw insertError;

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("nom, date_limite_inscription")
    .eq("id", tournamentId)
    .single();

  const expiresAt = tournoi?.date_limite_inscription
    ? new Date(`${tournoi.date_limite_inscription}T23:59:59.000Z`).toISOString()
    : new Date(Date.now() + 90 * 24 * 3_600_000).toISOString();

  try {
    const invitation = await insererInvitation({
      kind: "tournament",
      resourceId: tournamentId,
      createdById: invitedById,
      invitedEmail,
      expiresAt,
    });
    const profils = await getPublicProfiles([invitedById]);
    await envoyerEmailInvitationTournoi({
      to: invitedEmail,
      organisateurNom: nomAffiche(profils.get(invitedById)),
      tournoiNom: tournoi?.nom ?? "tournoi",
      inviteUrl: invitation.url,
    });
  } catch (err) {
    await supabase
      .from("tournament_invites")
      .update({ statut: "annulee", responded_at: new Date().toISOString() })
      .eq("tournament_id", tournamentId)
      .eq("channel", "email")
      .eq("invited_email", invitedEmail)
      .eq("statut", "en_attente");
    throw err;
  }
}

export async function getInvitationLink(tournamentId: string): Promise<string> {
  const supabase = (await createClient());
  const { data, error } = await supabase
    .from("tournaments")
    .select("lien_invitation")
    .eq("id", tournamentId)
    .single();
  if (error) throw error;
  return `${(await siteOrigin())}/tournaments/join/${data.lien_invitation}`;
}

/** Fait tourner le token du lien partageable (invalide l'ancien lien). */
export async function regenerateInvitationLink(tournamentId: string): Promise<string> {
  const supabase = (await createClient());
  const token = randomUUID();
  const { error } = await supabase.from("tournaments").update({ lien_invitation: token }).eq("id", tournamentId);
  if (error) throw error;
  return `${(await siteOrigin())}/tournaments/join/${token}`;
}

/** Rejoint un tournoi via son lien partageable. Passe par la fonction security
 * definer join_via_lien (migration 019) qui valide le token côté serveur puis
 * inscrit l'appelant — la policy INSERT de tournament_participants ne peut pas
 * vérifier le token elle-même (faille H3, gate-crashing de tournois privés). */
export async function joinViaLien(tournamentId: string, token: string) {
  const supabase = (await createClient());
  const { error } = await supabase.rpc("join_via_lien", {
    p_tournament_id: tournamentId,
    p_token: token,
  });
  if (error) throw error;
}

export async function resolveInvitationToken(token: string): Promise<{ tournamentId: string } | null> {
  const supabase = (await createClient());
  const { data } = await supabase.from("tournaments").select("id").eq("lien_invitation", token).maybeSingle();
  return data ? { tournamentId: data.id } : null;
}

/** Un joueur invité (canal 'joueur') valide ou décline sa participation. */
export async function acceptInvite(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  const { error: inviteError } = await supabase
    .from("tournament_invites")
    .update({ statut: "acceptee", responded_at: new Date().toISOString() })
    .eq("tournament_id", tournamentId)
    .eq("invited_user_id", userId)
    .eq("statut", "en_attente");
  if (inviteError) throw inviteError;

  const { error: participantError } = await supabase
    .from("tournament_participants")
    .update({ statut: "inscrit" })
    .eq("tournament_id", tournamentId)
    .eq("user_id", userId);
  if (participantError) throw participantError;
}

export async function declineInvite(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  const { error: inviteError } = await supabase
    .from("tournament_invites")
    .update({ statut: "refusee", responded_at: new Date().toISOString() })
    .eq("tournament_id", tournamentId)
    .eq("invited_user_id", userId)
    .eq("statut", "en_attente");
  if (inviteError) throw inviteError;

  const { error: participantError } = await supabase
    .from("tournament_participants")
    .update({ statut: "retire" })
    .eq("tournament_id", tournamentId)
    .eq("user_id", userId);
  if (participantError) throw participantError;
}

/** "Valider mon inscription" : action unique couvrant les 3 canaux d'invitation.
 * Pour le canal email, la ligne tournament_participants n'existe pas encore
 * (aucun user_id tant que l'invité n'avait pas de compte) — elle est créée
 * ici, à la première connexion, après avoir réclamé l'invitation en attente
 * correspondant à son adresse email (cf. la policy dédiée dans
 * supabase/schema.sql). Pour le canal joueur, la ligne tournament_invites
 * existe déjà (créée par invite_existing_player) et est simplement marquée
 * acceptée ici. Le canal lien ne crée jamais de ligne tournament_invites,
 * rien à faire de ce côté. */
export async function confirmRegistration(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  await verifierCompatibiliteInscription(supabase, tournamentId, userId);

  const { data: moi } = await supabase.from("users").select("email").eq("id", userId).maybeSingle();
  if (moi?.email) {
    const { data: pendingEmailInvite } = await supabase
      .from("tournament_invites")
      .select("id")
      .eq("tournament_id", tournamentId)
      .eq("channel", "email")
      .eq("invited_email", moi.email)
      .eq("statut", "en_attente")
      .maybeSingle();

    if (pendingEmailInvite) {
      await supabase
        .from("tournament_invites")
        .update({ statut: "acceptee", responded_at: new Date().toISOString(), invited_user_id: userId })
        .eq("id", pendingEmailInvite.id);
    }
  }

  // Invitation email déjà rattachée par claim_invitation (le compte a pu
  // être créé avec une autre adresse que celle invitée — le jeton fait foi).
  await supabase
    .from("tournament_invites")
    .update({ statut: "acceptee", responded_at: new Date().toISOString() })
    .eq("tournament_id", tournamentId)
    .eq("channel", "email")
    .eq("invited_user_id", userId)
    .eq("statut", "en_attente");

  await supabase
    .from("tournament_invites")
    .update({ statut: "acceptee", responded_at: new Date().toISOString() })
    .eq("tournament_id", tournamentId)
    .eq("channel", "joueur")
    .eq("invited_user_id", userId)
    .eq("statut", "en_attente");

  const { error } = await supabase
    .from("tournament_participants")
    .upsert({ tournament_id: tournamentId, user_id: userId, statut: "inscrit" });
  if (error) throw error;
}

/** Annule une invitation par email pas encore réclamée (aucun user_id
 * associé, donc hors de portée de remove_tournament_participant qui cible
 * par user_id) — self-service organisateur, déjà couvert par la policy
 * update de tournament_invites. */
export async function cancelEmailInvite(inviteId: string) {
  const supabase = (await createClient());
  const { data: invite } = await supabase
    .from("tournament_invites")
    .select("tournament_id, invited_email")
    .eq("id", inviteId)
    .eq("channel", "email")
    .maybeSingle();
  const { error } = await supabase
    .from("tournament_invites")
    .update({ statut: "annulee", responded_at: new Date().toISOString() })
    .eq("id", inviteId)
    .eq("channel", "email");
  if (error) throw error;
  if (invite?.invited_email) {
    await supabase
      .from("invitations")
      .update({ statut: "annulee" })
      .eq("kind", "tournament")
      .eq("resource_id", invite.tournament_id)
      .eq("invited_email", invite.invited_email)
      .eq("statut", "en_attente");
  }
}

/** Inscription instantanée à un tournoi ouvert (comportement historique,
 * extrait des actions inline qui existaient dans les pages tournois). */
export async function joinOpenTournament(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  const { data: tournament, error: fetchError } = await supabase
    .from("tournaments")
    .select("type")
    .eq("id", tournamentId)
    .single();
  if (fetchError || !tournament) throw fetchError ?? new Error("Tournoi introuvable");
  if (tournament.type !== "ouvert") {
    throw new Error("Ce tournoi n'est pas ouvert aux inscriptions libres");
  }
  await verifierCompatibiliteInscription(supabase, tournamentId, userId);

  const { error } = await supabase
    .from("tournament_participants")
    .upsert({ tournament_id: tournamentId, user_id: userId, statut: "inscrit" });
  if (error) throw error;
}

/** Désinscription volontaire — self-service, autorisée uniquement si le
 * joueur n'a encore joué aucun match validé dans ce tournoi (contrairement
 * au retrait par l'organisateur, verrouillé dès qu'un match existe, cf.
 * remove_tournament_participant : ici on tolère le retrait tant qu'aucun
 * résultat n'a été enregistré, un match assigné mais pas encore joué est
 * annulé au passage). Purement self-service : les deux écritures (sa propre
 * ligne tournament_participants, ses propres matchs) sont déjà couvertes par
 * les policies existantes, pas besoin de RPC. */
export async function unregisterSelf(tournamentId: string, userId: string) {
  const supabase = (await createClient());

  const { data: mesMatches } = await supabase
    .from("matches")
    .select("id, statut, pool_id")
    .eq("tournament_id", tournamentId)
    .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`);

  const aDejaJoue = (mesMatches ?? []).some((m) => m.statut === "valide" || m.statut === "valide_auto");
  if (aDejaJoue) {
    throw new Error("Vous avez déjà joué un match dans ce tournoi — désinscription impossible.");
  }

  for (const m of mesMatches ?? []) {
    if (m.statut !== "annule") {
      await supabase.from("matches").update({ statut: "annule" }).eq("id", m.id);
    }
  }

  const { error } = await supabase
    .from("tournament_participants")
    .update({ statut: "retire" })
    .eq("tournament_id", tournamentId)
    .eq("user_id", userId);
  if (error) throw error;

  // Les matchs annulés ci-dessus pouvaient être les derniers non terminaux de
  // leur poule : tente la clôture de chaque poule touchée, même best-effort
  // que dans applyEloAndClose (le batch quotidien rattrape un échec).
  const poolIds = [...new Set((mesMatches ?? []).map((m) => m.pool_id).filter(Boolean))] as string[];
  for (const poolId of poolIds) {
    try {
      await cloturerPouleSiTerminee(poolId, supabase);
    } catch (err) {
      console.error(`[poule] clôture de la poule ${poolId} échouée :`, err);
    }
  }
}

/** Retrait par l'organisateur — via la RPC security definer (verrouillée dès
 * que le tableau/les poules existent, cf. supabase/schema.sql). */
export async function removeParticipant(tournamentId: string, userId: string) {
  const supabase = (await createClient());
  const { error } = await supabase.rpc("remove_tournament_participant", {
    p_tournament_id: tournamentId,
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function updateMaxParticipants(tournamentId: string, maxParticipants: number | null) {
  const supabase = (await createClient());

  if (maxParticipants !== null) {
    const { count } = await supabase
      .from("tournament_participants")
      .select("user_id", { count: "exact", head: true })
      .eq("tournament_id", tournamentId)
      .neq("statut", "retire");
    if ((count ?? 0) > maxParticipants) {
      throw new Error(
        `Impossible : ${count} joueur(s) déjà inscrit(s)/invité(s), au-delà de ${maxParticipants}.`
      );
    }
  }

  const { error } = await supabase
    .from("tournaments")
    .update({ max_participants: maxParticipants })
    .eq("id", tournamentId);
  if (error) throw error;
}

export async function updateDateLimiteInscription(tournamentId: string, dateLimite: string | null) {
  const supabase = (await createClient());
  const { error } = await supabase
    .from("tournaments")
    .update({ date_limite_inscription: dateLimite })
    .eq("id", tournamentId);
  if (error) throw error;
}

/** Change la phase finale d'un tournoi en poules. Réservé à l'organisateur,
 * et seulement tant que les poules ne sont pas terminées. Le trigger
 * `protege_phase_finale_tournoi` refuse le même cas si cette vérification
 * est contournée. La session de l'organisateur écrit : le service-role
 * passerait le trigger sans ce contrôle. */
export async function modifierPhaseFinale(
  tournamentId: string,
  organisateurId: string,
  phaseFinale: boolean
) {
  const supabase = (await createClient());
  const { data: tournoi, error } = await supabase
    .from("tournaments")
    .select("format, organisateur_id, phase_finale")
    .eq("id", tournamentId)
    .single();
  if (error) throw error;
  if (!tournoi || tournoi.organisateur_id !== organisateurId) {
    throw new Error("Seul l'organisateur peut modifier la phase finale.");
  }
  if (tournoi.format !== "poule") {
    throw new Error("La phase finale ne concerne que les tournois en poules.");
  }
  if (tournoi.phase_finale === phaseFinale) return;

  const [{ data: pools, error: errPools }, { data: matchs, error: errMatchs }] = await Promise.all([
    supabase.from("tournament_pools").select("id").eq("tournament_id", tournamentId),
    supabase.from("matches").select("pool_id, round, statut").eq("tournament_id", tournamentId),
  ]);
  if (errPools) throw errPools;
  if (errMatchs) throw errMatchs;
  if (
    !phaseFinaleModifiable(
      pools ?? [],
      (matchs ?? []).map((match) => ({
        poolId: match.pool_id,
        statut: match.statut,
        round: match.round,
      }))
    )
  ) {
    throw new Error("Les poules sont terminées : la phase finale ne peut plus être modifiée.");
  }

  const { error: errMaj } = await supabase
    .from("tournaments")
    .update({ phase_finale: phaseFinale })
    .eq("id", tournamentId);
  if (errMaj) throw errMaj;
}

/** L'organisateur s'inscrit à son propre tournoi — jusqu'ici impossible : le
 * panneau d'invitation l'exclut volontairement (src/app/tournaments/[id]/page.tsx),
 * et il n'y a pas d'auto-inscription pour un tournoi privé. Statut "inscrit"
 * direct (pas d'étape "invite" à confirmer, il est déjà organisateur),
 * fonctionne pour les deux types de tournoi — même écriture self-service que
 * joinOpenTournament/rejoindreViaLien (policy "Un utilisateur s'inscrit
 * lui-même à un tournoi"). */
export async function registerOrganizer(tournamentId: string, organizerId: string) {
  const supabase = (await createClient());
  await verifierCompatibiliteInscription(supabase, tournamentId, organizerId);

  const { error } = await supabase
    .from("tournament_participants")
    .upsert({ tournament_id: tournamentId, user_id: organizerId, statut: "inscrit" });
  if (error) throw error;
}

/** Supprime le tournoi — réservé à l'organisateur, via la RPC security
 * definer delete_tournament (migration 015 : aucune policy DELETE n'existe
 * sur tournaments, cf. schema.sql). La liste des participants actifs est lue
 * AVANT l'appel RPC, car tournament_participants est en "on delete cascade"
 * et disparaît avec le tournoi — impossible de la retrouver après coup pour
 * notifier qui que ce soit. Chaque participant actif (hors organisateur, qui
 * vient de faire l'action lui-même) reçoit un email : contrairement à
 * generateMatches ci-dessous, il n'y a plus de page de tournoi à pointer une
 * fois supprimé, le CTA renvoie donc vers l'accueil plutôt que
 * /tournaments/{id}. */
export async function deleteTournament(tournamentId: string, organizerId: string) {
  const supabase = (await createClient());

  const { data: tournoi } = await supabase.from("tournaments").select("nom").eq("id", tournamentId).single();
  const { data: participantsData } = await supabase
    .from("tournament_participants")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .neq("statut", "retire")
    .neq("user_id", organizerId);

  const { error } = await supabase.rpc("delete_tournament", { p_tournament_id: tournamentId });
  if (error) throw error;

  await Promise.all(
    (participantsData ?? []).map(async (p) =>
      notifierJoueur(p.user_id, {
        sujet: `Tournoi annulé — ${tournoi?.nom ?? ""}`,
        titre: "Le tournoi a été supprimé",
        messageHtml: `Le tournoi <strong>${echapperHtml(tournoi?.nom)}</strong> a été supprimé par son organisateur. Vos matchs déjà validés dans ce tournoi restent dans votre historique ; les matchs en attente ont été annulés.`,
        url: (await siteOrigin()),
        cta: "Voir Openranking",
      })
    )
  );
}

/** Persiste le tirage calculé (seedPools ou seedBracket, cf.
 * src/lib/tournament-seeding.ts) via la RPC security definer
 * generate_tournament_matches, puis notifie chaque participant actif que le
 * tirage est disponible — jusqu'ici aucun email n'accompagnait cette étape,
 * contrairement à toute autre action de statut dans challenges.ts/matches.ts/
 * tournaments.ts (cf. convention dans AGENTS.md) ; ajouté ici plutôt que
 * dupliqué dans les deux appelants (bouton organisateur sur
 * /tournaments/[id] et runTournamentDrawBatch ci-dessous), les deux en
 * profitent. `supabase` est injectable pour ce dernier cas (job planifié via
 * le client service-role, aucune session organisateur active) ; le RPC
 * vérifie `auth.uid() = organisateur_id`, mais avec le service-role
 * auth.uid() est null — `null <> x` s'évalue à null, qu'un IF PL/pgSQL
 * traite comme faux, donc l'exception 'Non autorisé' n'est pas levée : ce
 * contournement n'est praticable que pour du code serveur de confiance, la
 * clé service-role n'étant jamais exposée au client. `dryRun` (propagé
 * depuis `?dryRun=1` sur `/api/cron`) saute le RPC — donc aucun tirage n'est
 * réellement généré ni persisté — et n'envoie aucun email réel, mais lit
 * quand même la liste des participants pour logger qui *aurait* été notifié. */
export async function generateMatches(
  tournamentId: string,
  format: "poule" | "elimination_directe",
  pools?: Pool[],
  bracket?: BracketResult,
  supabase?: AnySupabaseClient,
  dryRun = false
) {
  supabase ??= await createClient();
  if (dryRun) {
    console.log(`[batch:dry-run] générerait le tirage (${format}) du tournoi ${tournamentId}`);
  } else {
    const { error } = await supabase.rpc("generate_tournament_matches", {
      p_tournament_id: tournamentId,
      p_pools:
        format === "poule"
          ? (pools ?? []).map((p, i) => ({
              nom: p.nom,
              ordre: i,
              participant_user_ids: p.participants.map((x) => x.userId),
            }))
          : null,
      p_bracket: format === "elimination_directe" ? bracket : null,
    });
    if (error) throw error;
  }

  const { data: tournoi } = await supabase.from("tournaments").select("nom").eq("id", tournamentId).single();
  const { data: participantsData } = await supabase
    .from("tournament_participants")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .neq("statut", "retire");

  await Promise.all(
    (participantsData ?? []).map(async (p) =>
      notifierJoueur(
        p.user_id,
        {
          sujet: `Tirage disponible — ${tournoi?.nom ?? "votre tournoi"}`,
          titre: "Le tirage est disponible",
          messageHtml: `Le tirage du tournoi <strong>${echapperHtml(tournoi?.nom)}</strong> a été généré. Consultez vos matchs à jouer.`,
          url: `${(await siteOrigin())}/tournaments/${tournamentId}`,
          cta: "Voir le tournoi",
        },
        dryRun
      )
    )
  );
}

/** Génère automatiquement le tirage (poules/tableau) et les premiers matchs
 * une fois la date limite d'inscription dépassée (jour inclus) — appelée en
 * best-effort à chaque chargement de la page tournoi (visite organisateur)
 * ET, désormais, balayée pour tous les tournois éligibles par le job
 * planifié (cf. runTournamentDrawBatch ci-dessous), ce qui ne dépend plus
 * d'une visite organisateur. generate_tournament_matches (RPC security
 * definer, 004) exige `auth.uid() = organisateur_id` — cf. le commentaire
 * sur generateMatches ci-dessus pour pourquoi le client service-role passe
 * outre légitimement. Volontairement silencieuse dans tous les cas où il n'y
 * a rien à faire (pas encore dû, déjà généré, pas assez de participants,
 * appelant non autorisé...) — ne doit jamais faire échouer le rendu de la
 * page tournoi ni interrompre le balayage du batch. `supabase`/`dryRun` :
 * mêmes paramètres injectables que generateMatches, transmis tels quels.
 * Renvoie `true` si la fonction est allée jusqu'à tenter generateMatches
 * (réellement ou en dry-run), `false` pour toute sortie anticipée — sert à
 * runTournamentDrawBatch pour compter les tournois traités sans avoir à
 * re-vérifier l'état de `matches` après coup (qui ne change pas en dry-run). */
export async function autoGenerateIfDeadlinePassed(
  tournamentId: string,
  supabase?: AnySupabaseClient,
  dryRun = false
): Promise<boolean> {
  supabase ??= await createClient();
  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("format, pool_size, date_limite_inscription")
    .eq("id", tournamentId)
    .maybeSingle();
  if (!tournoi?.date_limite_inscription) return false;

  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (aujourdhui <= tournoi.date_limite_inscription) return false;

  const { count: nbMatchs } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  if ((nbMatchs ?? 0) > 0) return false;

  const { data: participantsData } = await supabase
    .from("tournament_participants")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .eq("statut", "inscrit");
  const userIds = (participantsData ?? []).map((p) => p.user_id);
  if (userIds.length === 0) return false;

  const { data: eloData } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating")
    .eq("sport", "tennis")
    .in("user_id", userIds);
  const eloParUserId = new Map((eloData ?? []).map((p: any) => [p.user_id, Number(p.elo_rating)]));
  const joueurs: SeedablePlayer[] = userIds.map((userId) => ({
    userId,
    elo: eloParUserId.get(userId) ?? ELO_INITIAL_PAR_DEFAUT,
  }));

  const seuil = tournoi.format === "poule" ? tournoi.pool_size ?? 4 : 2;
  if (joueurs.length < seuil) return false;

  try {
    if (tournoi.format === "poule") {
      await generateMatches(
        tournamentId,
        "poule",
        seedPools(joueurs, tournoi.pool_size ?? 4),
        undefined,
        supabase,
        dryRun
      );
    } else {
      await generateMatches(tournamentId, "elimination_directe", undefined, seedBracket(joueurs), supabase, dryRun);
    }
    return true;
  } catch {
    // Appelant non organisateur (RLS/RPC le bloque), ou matchs déjà générés
    // entre-temps par un appel concurrent — rien à faire, l'organisateur
    // relancera silencieusement à sa prochaine visite (ou le batch au
    // prochain passage, cf. runTournamentDrawBatch).
    return false;
  }
}

/**
 * Balaie tous les tournois dont la date limite d'inscription est dépassée et
 * qui n'ont pas encore de matchs, et applique autoGenerateIfDeadlinePassed à
 * chacun — jusqu'ici cette fonction ne s'exécutait qu'en best-effort à la
 * visite de l'organisateur (cf. son commentaire) ; ce balayage, exécuté par
 * le job planifié (src/lib/batch.ts) via le client service-role, la rend
 * effective même si l'organisateur ne revisite jamais la page. Le compte
 * `generes` vient directement de la valeur booléenne renvoyée par
 * autoGenerateIfDeadlinePassed plutôt que d'une re-vérification du nombre de
 * matchs avant/après (qui ne varierait jamais en dry-run, `matches` n'étant
 * alors jamais écrite). `dryRun` : cf. autoGenerateIfDeadlinePassed.
 */
export async function runTournamentDrawBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ generes: number }> {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const { data: tournois, error } = await supabase
    .from("tournaments")
    .select("id")
    .not("date_limite_inscription", "is", null)
    .lt("date_limite_inscription", aujourdhui);
  if (error) throw error;

  let generes = 0;
  for (const t of tournois ?? []) {
    const genere = await autoGenerateIfDeadlinePassed(t.id, supabase, dryRun);
    if (genere) generes++;
  }

  return { generes };
}

/**
 * Marque comme "expiree" toute invitation encore "en_attente" dont le
 * tournoi a dépassé sa date limite d'inscription — au-delà de cette date le
 * tirage est généré (cf. runTournamentDrawBatch) et les inscriptions n'ont
 * plus de sens. Le statut 'expiree' existe dans le schéma depuis la
 * migration 004 mais n'était jusqu'ici jamais écrit ; ces invitations
 * restaient "en_attente" indéfiniment. Pour le canal 'joueur', la ligne
 * tournament_participants correspondante (statut 'invite') est également
 * repassée à 'retire', même geste que declineInvite — sinon le joueur
 * resterait affiché comme "invité" à un tournoi déjà clos. Le canal 'email'
 * non réclamé (invited_user_id encore null) n'a pas de ligne participant à
 * traiter. Notifie l'invité quand une adresse email est résolvable. `dryRun`
 * (propagé depuis `?dryRun=1` sur `/api/cron`) saute les deux updates et
 * n'envoie aucun email réel, ne fait que logger ce qui serait fait.
 */
export async function expireStaleTournamentInvites(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<number> {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const { data: tournoisExpires, error } = await supabase
    .from("tournaments")
    .select("id, nom")
    .not("date_limite_inscription", "is", null)
    .lt("date_limite_inscription", aujourdhui);
  if (error) throw error;
  const tournoisParId = new Map((tournoisExpires ?? []).map((t) => [t.id, t.nom]));
  const ids = [...tournoisParId.keys()];
  if (ids.length === 0) return 0;

  if (!dryRun) {
    await supabase
      .from("invitations")
      .update({ statut: "expiree" })
      .eq("kind", "tournament")
      .in("resource_id", ids)
      .eq("statut", "en_attente");
  }

  const { data: invitesExpirees, error: fetchInvitesError } = await supabase
    .from("tournament_invites")
    .select("id, tournament_id, channel, invited_user_id, invited_email")
    .in("tournament_id", ids)
    .eq("statut", "en_attente");
  if (fetchInvitesError) throw fetchInvitesError;
  if (!invitesExpirees || invitesExpirees.length === 0) return 0;

  for (const invite of invitesExpirees) {
    if (dryRun) {
      console.log(`[batch:dry-run] expirerait l'invitation ${invite.id} (tournoi ${invite.tournament_id})`);
    } else {
      const { error: updateError } = await supabase
        .from("tournament_invites")
        .update({ statut: "expiree", responded_at: new Date().toISOString() })
        .eq("id", invite.id)
        .eq("statut", "en_attente");
      if (updateError) throw updateError;

      if (invite.channel === "joueur" && invite.invited_user_id) {
        await supabase
          .from("tournament_participants")
          .update({ statut: "retire" })
          .eq("tournament_id", invite.tournament_id)
          .eq("user_id", invite.invited_user_id);
      }
    }

    const tournamentNom = tournoisParId.get(invite.tournament_id) ?? "";
    const sujet = `Invitation expirée — ${tournamentNom}`;
    const messageHtml = `La date limite d'inscription du tournoi <strong>${echapperHtml(tournamentNom)}</strong> est passée sans réponse de votre part. L'invitation est expirée.`;
    if (invite.invited_user_id) {
      await notifierJoueur(
        invite.invited_user_id,
        {
          sujet,
          titre: "Invitation expirée",
          messageHtml,
          url: `${(await siteOrigin())}/tournaments`,
          cta: "Voir les tournois",
        },
        dryRun
      );
    } else {
      await sendPlayerEmail(
        invite.invited_email,
        sujet,
        emailTemplate("Invitation expirée", messageHtml, `${(await siteOrigin())}/tournaments`, "Voir les tournois"),
        dryRun
      );
    }
  }

  return invitesExpirees.length;
}

/**
 * Rappelle aux joueurs qu'ils ont un match de tournoi encore à jouer
 * (`matches.tournament_id` non nul, `statut = 'en_attente'`, `score_propose`
 * encore null — pas déjà proposé) — fonctionnalité documentée dans la PRD
 * (section 4.4, "Rappels quotidiens automatiques aux joueurs ayant un match
 * à jouer") mais jamais implémentée jusqu'ici. Distincte de la relance de
 * validation de score (`runScoreValidationBatch`, `matches.ts`), qui ne
 * concerne un match qu'une fois qu'un score y a déjà été proposé — les
 * défis directs n'ont pas besoin de cette relance-ci, la pression du délai
 * d'expiration du défi (72h, avant même la création du match) suffit.
 * Aucun compteur de type `nb_rappels_envoyes` ici : contrairement au score,
 * il n'y a pas de délai après lequel une action automatique se substitue au
 * joueur — le match reste "à jouer" tant qu'aucun score n'est saisi, donc un
 * rappel part à chaque exécution du batch (quotidienne, cf. vercel.json) pour
 * chaque match encore non joué. `dryRun` (propagé depuis `?dryRun=1` sur
 * `/api/cron`) n'envoie aucun email réel — cette fonction n'a de toute façon
 * aucune écriture en base à sauter, seulement des lectures et des envois.
 */
export async function sendTournamentMatchReminders(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<number> {
  const { data: matches, error } = await supabase
    .from("matches")
    .select("id, joueur1_id, joueur2_id, tournament_id")
    .not("tournament_id", "is", null)
    .eq("statut", "en_attente")
    .is("score_propose", null);
  if (error) throw error;
  if (!matches || matches.length === 0) return 0;

  const tournamentIds = [...new Set(matches.map((m) => m.tournament_id as string))];
  const { data: tournoisData } = await supabase.from("tournaments").select("id, nom").in("id", tournamentIds);
  const nomParTournoi = new Map((tournoisData ?? []).map((t) => [t.id, t.nom]));

  const joueurIds = [...new Set(matches.flatMap((m) => [m.joueur1_id, m.joueur2_id]))];
  const profils = new Map<string, PublicProfile>();
  for (let i = 0; i < joueurIds.length; i += 200) {
    const part = await getPublicProfiles(joueurIds.slice(i, i + 200));
    for (const [id, profil] of part) profils.set(id, profil);
  }

  for (const match of matches) {
    const tournamentNom = nomParTournoi.get(match.tournament_id as string) ?? "";
    const tournamentNomEsc = echapperHtml(tournamentNom);
    await Promise.all(
      [match.joueur1_id, match.joueur2_id].map(async (joueurId) => {
        const autreId = joueurId === match.joueur1_id ? match.joueur2_id : match.joueur1_id;
        const autreNom = nomAffiche(profils.get(autreId));
        const lieu = tournamentNom ? ` dans le tournoi <strong>${tournamentNomEsc}</strong>` : "";
        return notifierJoueur(
          joueurId,
          {
            sujet: tournamentNom
              ? `Rappel — match contre ${autreNom} (${tournamentNom})`
              : `Rappel — match contre ${autreNom}`,
            titre: "Un match de tournoi vous attend",
            messageHtml: `Vous avez un match à jouer contre <strong>${echapperHtml(autreNom)}</strong>${lieu}. Une fois joué, saisissez le score sur Openranking.`,
            url: `${(await siteOrigin())}/tournaments/${match.tournament_id}`,
            cta: "Voir le tournoi",
            ...(autreId ? { reponseA: { userId: autreId, nom: autreNom } } : {}),
          },
          dryRun
        );
      })
    );
  }

  return matches.length;
}

type TournoiVideExpire = {
  id: string;
  nom: string;
  date_fin: string;
  organisateur_id: string;
};

/**
 * Supprime les tournois, publics ou privés, dont la date de fin annoncée est
 * dépassée de `delai_sans_match_mois` (défaut 3) sans qu'aucun match n'ait
 * été joué. La liste vient de `lister_tournois_vides_expires` ; chaque
 * tournoi est revérifié (un score a pu arriver entre-temps) puis supprimé
 * via `delete_tournament` (annule les matchs non terminés, cascade les
 * inscrits). L'organisateur et les joueurs au statut `inscrit` reçoivent
 * un email. Les invitations de non-inscrits encore ouvertes sont annulées
 * avant la suppression, sinon le lien `/i/…` pointerait un tournoi disparu.
 *
 * Un tournoi sans `date_fin` n'est jamais concerné. `dryRun` ne supprime
 * rien et n'envoie rien.
 */
export async function runTournoisVidesBatch(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<{ supprimes: number; echecs: number }> {
  const { data, error } = await supabase.rpc("lister_tournois_vides_expires");
  if (error) throw error;

  const tournois = (data ?? []) as TournoiVideExpire[];
  const mois = await lireDelaiSansMatchMois(supabase);
  let supprimes = 0;
  let echecs = 0;

  for (const tournoi of tournois) {
    try {
      const { data: matchs, error: matchsError } = await supabase
        .from("matches")
        .select("statut, score_propose")
        .eq("tournament_id", tournoi.id);
      if (matchsError) throw matchsError;
      if ((matchs ?? []).some((m) => matchCompteCommeJoue(m.statut, m.score_propose))) continue;

      const { data: inscrits, error: inscritsError } = await supabase
        .from("tournament_participants")
        .select("user_id")
        .eq("tournament_id", tournoi.id)
        .eq("statut", "inscrit");
      if (inscritsError) throw inscritsError;

      const destinataireIds = [
        ...new Set([tournoi.organisateur_id, ...(inscrits ?? []).map((p) => p.user_id)]),
      ];

      if (dryRun) {
        console.log(
          `[batch:dry-run] supprimerait le tournoi ${tournoi.id} (${tournoi.nom}), notifierait ${destinataireIds.length} joueur(s)`
        );
        supprimes++;
        continue;
      }

      const { error: invitationsError } = await supabase
        .from("invitations")
        .update({ statut: "annulee" })
        .eq("kind", "tournament")
        .eq("resource_id", tournoi.id)
        .eq("statut", "en_attente");
      if (invitationsError) throw invitationsError;

      const { error: deleteError } = await supabase.rpc("delete_tournament", {
        p_tournament_id: tournoi.id,
      });
      if (deleteError) throw deleteError;

      const { data: comptes } = await supabase
        .from("users")
        .select("id, email, is_deleted")
        .in("id", destinataireIds);
      const dateFin = formatDate(tournoi.date_fin) ?? tournoi.date_fin;
      const sujetNom = tournoi.nom.replace(/[\r\n]+/g, " ").trim();
      await Promise.all(
        (comptes ?? [])
          .filter((c) => !c.is_deleted)
          .map(async (c) =>
            notifierJoueur(c.id, {
              sujet: `Tournoi supprimé — ${sujetNom}`,
              titre: "Tournoi supprimé",
              messageHtml: `Le tournoi <strong>${echapperHtml(tournoi.nom)}</strong> (date de fin : ${echapperHtml(dateFin)}) n'a eu aucun match joué dans les ${mois} mois qui ont suivi. Il a été supprimé.`,
              url: (await siteOrigin()),
              cta: "Retour à l'accueil",
            })
          )
      );
      supprimes++;
    } catch (err) {
      echecs++;
      console.error(`[batch] suppression du tournoi ${tournoi.id} échouée :`, err);
    }
  }

  return { supprimes, echecs };
}
