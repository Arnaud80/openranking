import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { seedBracket, seedPools, type BracketResult, type Pool, type SeedablePlayer } from "@/lib/tournament-seeding";
import { siteOrigin } from "@/lib/site";
import { emailTemplate, getUserEmail, sendEmail } from "@/lib/email";

export * from "@/lib/tournament-seeding";

/** Crée un tournoi. `lienInvitation`, si fourni, est le token pré-généré côté
 * assistant de création (étape "Invitations") plutôt que de laisser la
 * colonne utiliser son défaut aléatoire. */
export async function createTournament(params: {
  organisateurId: string;
  nom: string;
  type: "prive" | "ouvert";
  format: "poule" | "elimination_directe";
  poolSize: number | null;
  dateDebut: string | null;
  dateFin: string | null;
  dateLimiteInscription: string | null;
  maxParticipants: number | null;
  lienInvitation?: string;
}) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tournaments")
    .insert({
      nom: params.nom,
      organisateur_id: params.organisateurId,
      sport: "tennis",
      type: params.type,
      format: params.format,
      pool_size: params.format === "poule" ? params.poolSize : null,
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
  const supabase = createClient();
  const { error } = await supabase.rpc("invite_existing_player", {
    p_tournament_id: tournamentId,
    p_user_id: userId,
  });
  if (error) throw error;

  const { data: tournoi } = await supabase.from("tournaments").select("nom").eq("id", tournamentId).single();
  const email = await getUserEmail(userId);
  await sendEmail(
    email,
    `Invitation au tournoi ${tournoi?.nom ?? ""}`.trim(),
    emailTemplate(
      "Invitation à un tournoi",
      `Vous avez été invité(e) à participer au tournoi <strong>${tournoi?.nom ?? ""}</strong> sur Openranking.`,
      `${siteOrigin()}/tournaments/${tournamentId}`,
      "Voir le tournoi"
    )
  );
}

/** Invite par email un joueur non encore inscrit : enregistre l'invitation
 * puis délègue l'envoi du mail à l'API admin Supabase Auth (seule à pouvoir
 * créer une invitation auth.users et envoyer l'email correspondant). */
export async function inviteByEmail(
  tournamentId: string,
  invitedById: string,
  email: string,
  tournamentPath: string
) {
  const supabase = createClient();
  const { error: insertError } = await supabase.from("tournament_invites").insert({
    tournament_id: tournamentId,
    invited_by_id: invitedById,
    channel: "email",
    invited_email: email,
  });
  if (insertError) throw insertError;

  const admin = createAdminClient();
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${siteOrigin()}/auth/callback?next=${encodeURIComponent(`${tournamentPath}?invite=1`)}`,
  });
  if (inviteError) throw inviteError;
}

export async function getInvitationLink(tournamentId: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tournaments")
    .select("lien_invitation")
    .eq("id", tournamentId)
    .single();
  if (error) throw error;
  return `${siteOrigin()}/tournaments/join/${data.lien_invitation}`;
}

/** Fait tourner le token du lien partageable (invalide l'ancien lien). */
export async function regenerateInvitationLink(tournamentId: string): Promise<string> {
  const supabase = createClient();
  const token = randomUUID();
  const { error } = await supabase.from("tournaments").update({ lien_invitation: token }).eq("id", tournamentId);
  if (error) throw error;
  return `${siteOrigin()}/tournaments/join/${token}`;
}

export async function resolveInvitationToken(token: string): Promise<{ tournamentId: string } | null> {
  const supabase = createClient();
  const { data } = await supabase.from("tournaments").select("id").eq("lien_invitation", token).maybeSingle();
  return data ? { tournamentId: data.id } : null;
}

/** Un joueur invité (canal 'joueur') valide ou décline sa participation. */
export async function acceptInvite(tournamentId: string, userId: string) {
  const supabase = createClient();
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
  const supabase = createClient();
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
  const supabase = createClient();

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
  const supabase = createClient();
  const { error } = await supabase
    .from("tournament_invites")
    .update({ statut: "annulee", responded_at: new Date().toISOString() })
    .eq("id", inviteId)
    .eq("channel", "email");
  if (error) throw error;
}

/** Inscription instantanée à un tournoi ouvert (comportement historique,
 * extrait des actions inline qui existaient dans les pages tournois). */
export async function joinOpenTournament(tournamentId: string, userId: string) {
  const supabase = createClient();
  const { data: tournament, error: fetchError } = await supabase
    .from("tournaments")
    .select("type")
    .eq("id", tournamentId)
    .single();
  if (fetchError || !tournament) throw fetchError ?? new Error("Tournoi introuvable");
  if (tournament.type !== "ouvert") {
    throw new Error("Ce tournoi n'est pas ouvert aux inscriptions libres");
  }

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
  const supabase = createClient();

  const { data: mesMatches } = await supabase
    .from("matches")
    .select("id, statut")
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
}

/** Retrait par l'organisateur — via la RPC security definer (verrouillée dès
 * que le tableau/les poules existent, cf. supabase/schema.sql). */
export async function removeParticipant(tournamentId: string, userId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("remove_tournament_participant", {
    p_tournament_id: tournamentId,
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function updateMaxParticipants(tournamentId: string, maxParticipants: number | null) {
  const supabase = createClient();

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
  const supabase = createClient();
  const { error } = await supabase
    .from("tournaments")
    .update({ date_limite_inscription: dateLimite })
    .eq("id", tournamentId);
  if (error) throw error;
}

/** L'organisateur s'inscrit à son propre tournoi — jusqu'ici impossible : le
 * panneau d'invitation l'exclut volontairement (src/app/tournaments/[id]/page.tsx),
 * et il n'y a pas d'auto-inscription pour un tournoi privé. Statut "inscrit"
 * direct (pas d'étape "invite" à confirmer, il est déjà organisateur),
 * fonctionne pour les deux types de tournoi — même écriture self-service que
 * joinOpenTournament/rejoindreViaLien (policy "Un utilisateur s'inscrit
 * lui-même à un tournoi"). */
export async function registerOrganizer(tournamentId: string, organizerId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("tournament_participants")
    .upsert({ tournament_id: tournamentId, user_id: organizerId, statut: "inscrit" });
  if (error) throw error;
}

/** Persiste le tirage calculé (seedPools ou seedBracket, cf.
 * src/lib/tournament-seeding.ts) via la RPC security definer
 * generate_tournament_matches. */
export async function generateMatches(
  tournamentId: string,
  format: "poule" | "elimination_directe",
  pools?: Pool[],
  bracket?: BracketResult
) {
  const supabase = createClient();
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

/** Génère automatiquement le tirage (poules/tableau) et les premiers matchs
 * une fois la date limite d'inscription dépassée (jour inclus) — appelée en
 * best-effort à chaque chargement de la page tournoi plutôt que sur un vrai
 * cron : ce projet n'a pas encore d'infra de tâches planifiées (cf. la note
 * équivalente dans CLAUDE.md pour le refus auto à 72h et les rappels de
 * score). generate_tournament_matches (RPC security definer, 004) exige déjà
 * auth.uid() = organisateur_id — cette fonction ne s'exécute donc
 * effectivement que si l'ORGANISATEUR revisite la page après la date limite,
 * pas à la visite d'un participant ou d'un tiers. Volontairement silencieuse
 * dans tous les cas où il n'y a rien à faire (pas encore dû, déjà généré, pas
 * assez de participants, appelant non autorisé...) — ne doit jamais faire
 * échouer le rendu de la page tournoi. */
export async function autoGenerateIfDeadlinePassed(tournamentId: string): Promise<void> {
  const supabase = createClient();

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("format, pool_size, date_limite_inscription")
    .eq("id", tournamentId)
    .maybeSingle();
  if (!tournoi?.date_limite_inscription) return;

  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (aujourdhui <= tournoi.date_limite_inscription) return;

  const { count: nbMatchs } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  if ((nbMatchs ?? 0) > 0) return;

  const { data: participantsData } = await supabase
    .from("tournament_participants")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .eq("statut", "inscrit");
  const userIds = (participantsData ?? []).map((p) => p.user_id);
  if (userIds.length === 0) return;

  const { data: eloData } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating")
    .eq("sport", "tennis")
    .in("user_id", userIds);
  const eloParUserId = new Map((eloData ?? []).map((p: any) => [p.user_id, Number(p.elo_rating)]));
  const joueurs: SeedablePlayer[] = userIds.map((userId) => ({ userId, elo: eloParUserId.get(userId) ?? 1200 }));

  const seuil = tournoi.format === "poule" ? tournoi.pool_size ?? 4 : 2;
  if (joueurs.length < seuil) return;

  try {
    if (tournoi.format === "poule") {
      await generateMatches(tournamentId, "poule", seedPools(joueurs, tournoi.pool_size ?? 4));
    } else {
      await generateMatches(tournamentId, "elimination_directe", undefined, seedBracket(joueurs));
    }
  } catch {
    // Appelant non organisateur (RLS/RPC le bloque), ou matchs déjà générés
    // entre-temps par un appel concurrent — rien à faire, l'organisateur
    // relancera silencieusement à sa prochaine visite.
  }
}
