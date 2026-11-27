import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicProfiles, type PublicProfile } from "@/lib/public-profiles";
import { formatDate, nomAffiche } from "@/lib/format";
import { blocMessagePersonnel, echapperHtml, emailTemplate, findUserByEmail, notifierJoueur, sendPlayerEmail } from "@/lib/email";
import { emailInviteErreur, normaliserEmailInvite } from "@/lib/invite-email";
import {
  annulerInvitationRessource,
  envoyerEmailInvitationDefi,
  insererInvitation,
} from "@/lib/invitations";
import { siteOrigin } from "@/lib/site";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { raisonProfilIncomplet } from "@/lib/profil-complet";
import { normaliserMessageDefi } from "@/lib/challenge-message";

function versJoueurCompatibilite(profil: PublicProfile | undefined) {
  return { sexe: profil?.sexe ?? null, preferenceMixite: profil?.preference_mixite ?? "peu_importe" };
}

type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/**
 * Nombre de défis "pending" déjà envoyés par ce joueur / limite autorisée
 * (`admin_settings.max_defis_simultanes_tennis`, 3 par défaut pour le
 * tennis). Exportée séparément de `createChallenge` pour permettre à
 * `/challenges/new` de vérifier la règle *avant* d'afficher le formulaire
 * (cf. `createChallenge` ci-dessous pour pourquoi la vérification est aussi
 * refaite côté serveur au moment de l'insertion).
 */
export async function getChallengeSlotsInfo(challengerId: string) {
  const supabase = (await createClient());

  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "max_defis_simultanes_tennis")
    .single();

  const max = (settingRow?.valeur as number) ?? 3;

  const { count } = await supabase
    .from("challenges")
    .select("id", { count: "exact", head: true })
    .eq("challenger_id", challengerId)
    .eq("statut", "pending");

  return { max, count: count ?? 0 };
}

/**
 * Nombre de matchs "hors tournoi" (nés d'un défi, ou déclarés directement via
 * `declarerMatchNonPlanifie`, cf. matches.ts — les deux ont `tournament_id`
 * null, jamais l'un et l'autre à la fois) encore "en attente de résultat"
 * pour ce joueur (statut ni "valide"/"valide_auto" ni "annule") / limite
 * autorisée (même réglage `admin_settings.max_defis_simultanes_tennis` que
 * `getChallengeSlotsInfo` : c'est le même nombre "3" côté produit, pas de clé
 * séparée). Distincte de `getChallengeSlotsInfo` : celle-ci compte les
 * invitations encore "pending" (pas encore acceptées), celle-là compte les
 * matchs déjà lancés (acceptés, ou déclarés) dont le score n'est pas encore
 * validé — cf. `acceptChallenge`, qui vérifie cette limite pour le challenger
 * et l'adversaire avant de créer le match. Filtrer sur `tournament_id is
 * null` plutôt que sur `challenge_id is not null` (jusqu'au 2026-09-11) inclut
 * désormais aussi les matchs non planifiés dans ce même plafond, tout en
 * excluant toujours les matchs de tournoi — un match n'a jamais les deux id
 * renseignés en même temps. Les `match_proposals` encore `en_attente` de
 * l'auteur (invitation d'un non-inscrit à la saisie d'un score) occupent le
 * même slot : sinon on pourrait en envoyer hors plafond.
 */
export async function getActiveChallengeMatchesInfo(userId: string) {
  const supabase = (await createClient());

  const { data: settingRow } = await supabase
    .from("admin_settings")
    .select("valeur")
    .eq("cle", "max_defis_simultanes_tennis")
    .single();

  const max = (settingRow?.valeur as number) ?? 3;

  const { count } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .is("tournament_id", null)
    .in("statut", ["en_attente", "contre_proposition", "litige"])
    .or(`joueur1_id.eq.${userId},joueur2_id.eq.${userId}`);

  const { count: propositions } = await supabase
    .from("match_proposals")
    .select("id", { count: "exact", head: true })
    .eq("auteur_id", userId)
    .eq("statut", "en_attente");

  return { max, count: (count ?? 0) + (propositions ?? 0) };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DefiPossibilite = {
  possible: boolean;
  /** null quand le défi est possible ; sinon la raison, affichable telle
   * quelle (bouton désactivé sur la carte de survol, encart sur /players/[id]). */
  raison: string | null;
};

/**
 * Le joueur `challengerId` peut-il défier `opponentId` en l'état ? Réunit en
 * un seul endroit les règles que `createChallenge` applique de toute façon au
 * moment de l'envoi : plafond de défis en attente, pas de second défi/match
 * avec la même personne, compatibilité de mixité, compte supprimé.
 *
 * Sert uniquement à désactiver l'action *avant* le clic — même convention que
 * les plafonds sur `/challenges/new` (cf. AGENTS.md) : le contrôle bloquant
 * reste `createChallenge`, qui revérifie tout et peut refuser si l'état a
 * changé entre l'affichage et la soumission.
 */
export async function getDefiPossibilite(
  challengerId: string,
  opponentId: string
): Promise<DefiPossibilite> {
  if (!UUID_RE.test(opponentId) || !UUID_RE.test(challengerId)) {
    return { possible: false, raison: "Adversaire invalide." };
  }
  if (challengerId === opponentId) {
    return { possible: false, raison: "Vous ne pouvez pas vous défier vous-même." };
  }

  const supabase = (await createClient());
  const [slots, { count: defiEnCours }, { count: matchActif }, profils] = await Promise.all([
    getChallengeSlotsInfo(challengerId),
    supabase
      .from("challenges")
      .select("id", { count: "exact", head: true })
      .eq("statut", "pending")
      .or(
        `and(challenger_id.eq.${challengerId},opponent_id.eq.${opponentId}),and(challenger_id.eq.${opponentId},opponent_id.eq.${challengerId})`
      ),
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .is("tournament_id", null)
      .in("statut", ["en_attente", "contre_proposition", "litige"])
      .or(
        `and(joueur1_id.eq.${challengerId},joueur2_id.eq.${opponentId}),and(joueur1_id.eq.${opponentId},joueur2_id.eq.${challengerId})`
      ),
    getPublicProfiles([challengerId, opponentId]),
  ]);

  if (profils.get(opponentId)?.is_deleted) {
    return { possible: false, raison: "Ce compte a été supprimé." };
  }
  const incomplet = raisonProfilIncomplet(profils.get(challengerId));
  if (incomplet) return { possible: false, raison: incomplet };
  if ((defiEnCours ?? 0) > 0 || (matchActif ?? 0) > 0) {
    return { possible: false, raison: "Vous avez déjà un défi ou un match en cours avec ce joueur." };
  }
  if (slots.count >= slots.max) {
    return {
      possible: false,
      raison: `Vous avez déjà ${slots.max} défis en attente de réponse. Annulez-en un depuis la page Défis pour en lancer un nouveau.`,
    };
  }
  const erreurCompatibilite = verifierCompatibiliteDefi(
    versJoueurCompatibilite(profils.get(challengerId)),
    versJoueurCompatibilite(profils.get(opponentId))
  );
  if (erreurCompatibilite) return { possible: false, raison: erreurCompatibilite };

  return { possible: true, raison: null };
}

async function delaiReponseHeures(cle: "delai_reponse_defi_heures" | "delai_reponse_defi_non_inscrit_heures", defaut: number) {
  const supabase = (await createClient());
  const { data } = await supabase.from("admin_settings").select("valeur").eq("cle", cle).maybeSingle();
  const n = Number(data?.valeur);
  return Number.isFinite(n) && n > 0 ? n : defaut;
}

function expiresAtIso(heures: number): string {
  return new Date(Date.now() + heures * 3_600_000).toISOString();
}

export type CreateChallengeResult = {
  id: string;
  opponent_id: string | null;
  expires_at: string;
  inviteUrl?: string;
};

/**
 * Crée un défi en respectant les règles métier :
 * - un joueur ne peut avoir plus de N défis "pending" envoyés simultanément
 *   (N défini dans admin_settings, 3 par défaut pour le tennis) ;
 * - un joueur ne peut pas avoir plus d'un défi/match actif à la fois avec la
 *   même personne (dans un sens comme dans l'autre) — pas de double
 *   invitation tant que le premier défi n'est pas résolu (accepté, refusé,
 *   expiré ou annulé) et, s'il a été accepté, tant que le match qui en est
 *   né n'est pas terminé.
 * - un non-inscrit s'invite par `invitedEmail` (mail Resend + jeton) ou
 *   `asLink` (lien à copier, usage unique). Si l'email correspond déjà à un
 *   compte, on retombe sur le flux classique.
 *
 * `/challenges/new` fait déjà la vérification du nombre de défis en amont via
 * `getChallengeSlotsInfo` pour ne pas afficher le formulaire d'envoi quand la
 * limite est atteinte, mais le contrôle est refait ici (et reste bloquant) :
 * c'est la seule garantie contre une double soumission concurrente (deux
 * onglets, retry réseau) entre le rendu de la page et la soumission.
 */
export async function createChallenge(params: {
  challengerId: string;
  opponentId?: string | null;
  invitedEmail?: string | null;
  /** Lien à usage unique, sans email : le premier compte qui réclame le jeton
   * devient l'adversaire. */
  asLink?: boolean;
  sport: string;
  /** Mot facultatif joint à l'invitation, repris dans l'email et affiché
   * avec le défi des deux côtés. */
  message?: string | null;
}): Promise<CreateChallengeResult> {
  const profilDemandeur = await getPublicProfiles([params.challengerId]);
  const incomplet = raisonProfilIncomplet(profilDemandeur.get(params.challengerId));
  if (incomplet) throw new Error(incomplet);

  const message = normaliserMessageDefi(params.message);

  let opponentId = params.opponentId?.trim() || null;
  let invitedEmail: string | null = null;

  if (params.asLink) {
    opponentId = null;
  } else if (!opponentId && params.invitedEmail) {
    const erreurEmail = emailInviteErreur(params.invitedEmail);
    if (erreurEmail) throw new Error(erreurEmail);
    invitedEmail = normaliserEmailInvite(params.invitedEmail);
    const existant = await findUserByEmail(invitedEmail);
    if (existant) {
      if (existant.is_deleted) throw new Error("Ce compte a été supprimé.");
      if (existant.id === params.challengerId) {
        throw new Error("Vous ne pouvez pas vous défier vous-même.");
      }
      opponentId = existant.id;
      invitedEmail = null;
    }
  }

  if (opponentId) {
    if (!UUID_RE.test(opponentId)) throw new Error("Adversaire invalide.");
    return createChallengeVersInscrit({
      challengerId: params.challengerId,
      opponentId,
      sport: params.sport,
      message,
    });
  }

  if (!params.asLink && !invitedEmail) {
    throw new Error("Choisissez un adversaire, saisissez un email, ou créez un lien.");
  }

  const supabase = (await createClient());
  const { max: maxSimultane, count } = await getChallengeSlotsInfo(params.challengerId);
  if (count >= maxSimultane) {
    throw new Error(
      `Vous avez déjà ${maxSimultane} défis en attente. Attendez une réponse avant d'en envoyer un nouveau.`
    );
  }

  if (invitedEmail) {
    const { count: dejaCetEmail } = await supabase
      .from("challenges")
      .select("id", { count: "exact", head: true })
      .eq("challenger_id", params.challengerId)
      .eq("statut", "pending")
      .eq("invited_email", invitedEmail);
    if ((dejaCetEmail ?? 0) > 0) {
      throw new Error("Vous avez déjà un défi en attente vers cette adresse email.");
    }
  }

  const heures = await delaiReponseHeures("delai_reponse_defi_non_inscrit_heures", 168);
  const expiresAt = expiresAtIso(heures);

  const { data, error } = await supabase
    .from("challenges")
    .insert({
      challenger_id: params.challengerId,
      opponent_id: null,
      invited_email: invitedEmail,
      sport: params.sport,
      statut: "pending",
      message,
      expires_at: expiresAt,
    })
    .select("id, opponent_id, expires_at")
    .single();
  if (error) throw error;

  let inviteUrl: string;
  try {
    const invitation = await insererInvitation({
      kind: "challenge",
      resourceId: data.id,
      createdById: params.challengerId,
      invitedEmail,
      expiresAt,
    });
    inviteUrl = invitation.url;
  } catch (err) {
    await supabase.from("challenges").update({ statut: "cancelled" }).eq("id", data.id).eq("statut", "pending");
    throw err;
  }

  if (invitedEmail) {
    const profils = await getPublicProfiles([params.challengerId]);
    const challengerNom = nomAffiche(profils.get(params.challengerId));
    await envoyerEmailInvitationDefi({
      to: invitedEmail,
      challengerNom,
      inviteUrl,
      message,
      echeance: formatDate(data.expires_at),
    });
  }

  return { ...data, inviteUrl };
}

async function createChallengeVersInscrit(params: {
  challengerId: string;
  opponentId: string;
  sport: string;
  message: string | null;
}): Promise<CreateChallengeResult> {
  const supabase = (await createClient());

  const { max: maxSimultane, count } = await getChallengeSlotsInfo(params.challengerId);

  if (count >= maxSimultane) {
    throw new Error(
      `Vous avez déjà ${maxSimultane} défis en attente. Attendez une réponse avant d'en envoyer un nouveau.`
    );
  }

  const { count: defiEnCoursAvecCetAdversaire } = await supabase
    .from("challenges")
    .select("id", { count: "exact", head: true })
    .eq("statut", "pending")
    .or(
      `and(challenger_id.eq.${params.challengerId},opponent_id.eq.${params.opponentId}),and(challenger_id.eq.${params.opponentId},opponent_id.eq.${params.challengerId})`
    );
  if ((defiEnCoursAvecCetAdversaire ?? 0) > 0) {
    throw new Error("Vous avez déjà un défi en attente avec ce joueur.");
  }

  const { count: matchActifAvecCetAdversaire } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .is("tournament_id", null)
    .in("statut", ["en_attente", "contre_proposition", "litige"])
    .or(
      `and(joueur1_id.eq.${params.challengerId},joueur2_id.eq.${params.opponentId}),and(joueur1_id.eq.${params.opponentId},joueur2_id.eq.${params.challengerId})`
    );
  if ((matchActifAvecCetAdversaire ?? 0) > 0) {
    throw new Error("Vous avez déjà un match en cours avec ce joueur.");
  }

  const profilsAvant = await getPublicProfiles([params.challengerId, params.opponentId]);
  const erreurCompatibilite = verifierCompatibiliteDefi(
    versJoueurCompatibilite(profilsAvant.get(params.challengerId)),
    versJoueurCompatibilite(profilsAvant.get(params.opponentId))
  );
  if (erreurCompatibilite) throw new Error(erreurCompatibilite);

  const { data, error } = await supabase
    .from("challenges")
    .insert({
      challenger_id: params.challengerId,
      opponent_id: params.opponentId,
      sport: params.sport,
      statut: "pending",
      message: params.message,
    })
    .select("id, opponent_id, expires_at")
    .single();

  if (error) throw error;

  const profils = await getPublicProfiles([params.challengerId]);
  const challengerNom = nomAffiche(profils.get(params.challengerId));
  const echeance = formatDate(data.expires_at);
  await notifierJoueur(params.opponentId, {
    sujet: `Nouveau défi de ${challengerNom}`,
    titre: "Vous avez reçu un défi",
    messageHtml: `<strong>${echapperHtml(challengerNom)}</strong> vous a défié sur Openranking. ${echeance ? `Répondez avant le ${echeance}.` : "Répondez avant l'expiration du défi."}`,
    url: `${(await siteOrigin())}/challenges`,
    cta: "Voir le défi",
    apresCtaHtml: blocMessagePersonnel(params.message, challengerNom),
    reponseA: { userId: params.challengerId, nom: challengerNom },
  });

  return data;
}

/**
 * Accepte un défi : le défi accepté passe à "accepted" et un match est créé.
 * Un joueur peut gérer jusqu'à 3 défis simultanément : accepter l'un d'eux
 * n'annule plus les autres défis en attente du même challenger (l'ancienne
 * règle "le premier accepté annule les autres" a été retirée). En
 * contrepartie, ni le challenger ni l'adversaire ne peuvent avoir plus de 3
 * matchs de défi en attente de résultat en même temps — cf.
 * `getActiveChallengeMatchesInfo` — donc l'acceptation est bloquée tant que
 * l'un des deux n'en a pas terminé un.
 */
export async function acceptChallenge(challengeId: string, opponentId: string) {
  const supabase = (await createClient());

  const { data: challenge, error: fetchError } = await supabase
    .from("challenges")
    .select("*")
    .eq("id", challengeId)
    .eq("opponent_id", opponentId)
    .eq("statut", "pending")
    .single();

  // Seul le joueur défié (opponent_id) peut accepter, et seulement tant que le
  // défi est "pending". Sans ce garde, le challenger pouvait auto-accepter son
  // propre défi et fabriquer un match que l'adversaire n'a jamais validé
  // (faille H2).
  if (fetchError || !challenge) throw fetchError ?? new Error("Défi introuvable ou déjà traité.");

  const [challengerActifs, opponentActifs] = await Promise.all([
    getActiveChallengeMatchesInfo(challenge.challenger_id),
    getActiveChallengeMatchesInfo(challenge.opponent_id),
  ]);
  if (challengerActifs.count >= challengerActifs.max || opponentActifs.count >= opponentActifs.max) {
    throw new Error(
      `Un des deux joueurs a déjà ${challengerActifs.max} matchs de défi en attente de résultat. Il doit d'abord en terminer un avant de pouvoir accepter ce défi.`
    );
  }

  // Re-vérifié à l'acceptation (pas seulement à l'envoi) : la préférence de
  // mixité de l'un des deux joueurs a pu changer entre-temps, même logique
  // que les plafonds de défis/matchs actifs ci-dessus.
  const profilsAvant = await getPublicProfiles([challenge.challenger_id, challenge.opponent_id]);
  const incomplet = raisonProfilIncomplet(profilsAvant.get(opponentId));
  if (incomplet) throw new Error(incomplet);
  const erreurCompatibilite = verifierCompatibiliteDefi(
    versJoueurCompatibilite(profilsAvant.get(challenge.challenger_id)),
    versJoueurCompatibilite(profilsAvant.get(challenge.opponent_id))
  );
  if (erreurCompatibilite) throw new Error(erreurCompatibilite);

  const { data: accepted, error: acceptError } = await supabase
    .from("challenges")
    .update({ statut: "accepted" })
    .eq("id", challengeId)
    .eq("opponent_id", opponentId)
    .eq("statut", "pending")
    .select("id");

  if (acceptError) throw acceptError;
  if (!accepted || accepted.length === 0) throw new Error("Défi introuvable ou déjà traité.");

  // Création du match associé
  const { data: match, error: matchError } = await supabase
    .from("matches")
    .insert({
      challenge_id: challengeId,
      joueur1_id: challenge.challenger_id,
      joueur2_id: challenge.opponent_id,
      statut: "en_attente",
    })
    .select()
    .single();

  if (matchError) throw matchError;

  await supabase.from("challenges").update({ match_id: match.id }).eq("id", challengeId);

  const profils = await getPublicProfiles([challenge.opponent_id]);
  const opponentNom = nomAffiche(profils.get(challenge.opponent_id));
  await notifierJoueur(challenge.challenger_id, {
    sujet: `${opponentNom} a accepté votre défi`,
    titre: "Défi accepté",
    messageHtml: `<strong>${echapperHtml(opponentNom)}</strong> a accepté votre défi. Le match est lancé, à vous de jouer !`,
    url: `${(await siteOrigin())}/challenges`,
    cta: "Voir le match",
  });

  return match;
}

/**
 * Annule un défi envoyé : réservé au challenger (le `.eq("challenger_id", ...)`
 * agit comme garde-fou, même si la RLS l'empêcherait déjà), et seulement tant
 * que le défi est encore "pending" — une fois accepté/refusé/expiré, il n'y a
 * plus rien à annuler. Notifie l'adversaire par email.
 */
export async function cancelChallenge(challengeId: string, challengerId: string) {
  const supabase = (await createClient());

  const { data: challenge, error: fetchError } = await supabase
    .from("challenges")
    .select("opponent_id, invited_email")
    .eq("id", challengeId)
    .eq("challenger_id", challengerId)
    .eq("statut", "pending")
    .single();
  if (fetchError || !challenge) throw fetchError ?? new Error("Défi introuvable");

  const { error } = await supabase
    .from("challenges")
    .update({ statut: "cancelled" })
    .eq("id", challengeId)
    .eq("challenger_id", challengerId)
    .eq("statut", "pending");
  if (error) throw error;

  await annulerInvitationRessource("challenge", challengeId);

  const profils = await getPublicProfiles([challengerId]);
  const challengerNom = nomAffiche(profils.get(challengerId));
  const sujet = `${challengerNom} a annulé son défi`;
  const messageHtml = `<strong>${echapperHtml(challengerNom)}</strong> a annulé le défi qu'il vous avait envoyé.`;
  if (challenge.opponent_id) {
    await notifierJoueur(challenge.opponent_id, {
      sujet,
      titre: "Défi annulé",
      messageHtml,
      url: `${(await siteOrigin())}/challenges`,
      cta: "Voir mes défis",
    });
  } else {
    await sendPlayerEmail(
      challenge.invited_email,
      sujet,
      emailTemplate("Défi annulé", messageHtml, `${(await siteOrigin())}/challenges`, "Voir mes défis")
    );
  }
}

/**
 * Refuse un défi reçu : réservé à l'adversaire (le `.eq("opponent_id", ...)`
 * agit comme garde-fou, même si la RLS l'empêcherait déjà). Notifie le
 * challenger par email.
 */
export async function refuseChallenge(challengeId: string, opponentId: string) {
  const supabase = (await createClient());

  const { data: challenge, error: fetchError } = await supabase
    .from("challenges")
    .select("challenger_id")
    .eq("id", challengeId)
    .eq("opponent_id", opponentId)
    .single();
  if (fetchError || !challenge) throw fetchError ?? new Error("Défi introuvable");

  const { error } = await supabase
    .from("challenges")
    .update({ statut: "refused" })
    .eq("id", challengeId)
    .eq("opponent_id", opponentId);
  if (error) throw error;

  const profils = await getPublicProfiles([opponentId]);
  const opponentNom = nomAffiche(profils.get(opponentId));
  await notifierJoueur(challenge.challenger_id, {
    sujet: `${opponentNom} a refusé votre défi`,
    titre: "Défi refusé",
    messageHtml: `<strong>${echapperHtml(opponentNom)}</strong> a refusé votre défi. Vous pouvez en lancer un autre.`,
    url: `${(await siteOrigin())}/challenges/new`,
    cta: "Lancer un défi",
  });
}

/**
 * Refuse automatiquement tout défi encore "pending" dont le délai de réponse
 * est dépassé (challenges.expires_at < now(), 72h après l'envoi par défaut —
 * admin_settings.delai_reponse_defi_heures, appliqué au moment de l'insertion
 * via le default de colonne, pas relu ici). Contrepartie batch de
 * refuseChallenge : déclenchée par le job planifié (src/lib/batch.ts) plutôt
 * que par l'adversaire lui-même, donc sans session utilisateur active — le
 * client service-role est requis par défaut (aucun des deux joueurs n'a de
 * session pour satisfaire la RLS "Un utilisateur gère le statut de ses
 * propres défis"). Notifie les deux joueurs (ajouté 2026-08-23) : le
 * challenger, qui peut relancer un défi, et l'opponent, informé que le défi
 * qu'il n'a pas traité est désormais clos — même convention que partout
 * ailleurs dans ce fichier (cf. AGENTS.md "Application notification
 * emails").
 *
 * `dryRun` (propagé depuis `?dryRun=1` sur `/api/cron`, cf. src/lib/batch.ts)
 * saute l'update et n'envoie aucun email réel — sert à vérifier en préprod
 * comme en prod ce que le batch *ferait* sans toucher aux vrais défis ni
 * spammer de vrais utilisateurs pendant les tests.
 */
export async function autoRefuseExpiredChallenges(
  supabase: AnySupabaseClient = createAdminClient(),
  dryRun = false
): Promise<number> {
  const { data: expires, error } = await supabase
    .from("challenges")
    .select("id, challenger_id, opponent_id, invited_email")
    .eq("statut", "pending")
    .lt("expires_at", new Date().toISOString());
  if (error) throw error;
  if (!expires || expires.length === 0) return 0;

  for (const challenge of expires) {
    if (dryRun) {
      console.log(`[batch:dry-run] refuserait automatiquement le défi ${challenge.id}`);
    } else {
      const { error: updateError } = await supabase
        .from("challenges")
        .update({ statut: "expired" })
        .eq("id", challenge.id)
        .eq("statut", "pending");
      if (updateError) throw updateError;
      await supabase
        .from("invitations")
        .update({ statut: "expiree" })
        .eq("kind", "challenge")
        .eq("resource_id", challenge.id)
        .eq("statut", "en_attente");
    }

    const ids = [challenge.challenger_id, challenge.opponent_id].filter(Boolean) as string[];
    const profils = await getPublicProfiles(ids);
    const challengerNom = nomAffiche(profils.get(challenge.challenger_id));
    const opponentNom = challenge.opponent_id ? nomAffiche(profils.get(challenge.opponent_id)) : "";
    await notifierJoueur(
      challenge.challenger_id,
      {
        sujet: challenge.opponent_id
          ? `Votre défi envoyé à ${opponentNom} a expiré`
          : challenge.invited_email
            ? `Votre invitation de défi à ${challenge.invited_email} a expiré`
            : "Votre invitation de défi a expiré",
        titre: "Défi expiré",
        messageHtml: challenge.opponent_id
          ? `<strong>${echapperHtml(opponentNom)}</strong> n'a pas répondu à votre défi dans le délai imparti. Il est automatiquement refusé, vous pouvez en lancer un autre.`
          : challenge.invited_email
            ? `Personne ne s'est inscrit avec l'adresse <strong>${echapperHtml(challenge.invited_email)}</strong> pour répondre à votre défi dans le délai imparti. L'invitation est close, vous pouvez en lancer un autre.`
            : `Personne n'a rejoint votre défi dans le délai imparti. L'invitation est close, vous pouvez en lancer un autre.`,
        url: `${(await siteOrigin())}/challenges/new`,
        cta: "Lancer un défi",
      },
      dryRun
    );
    const messageAdversaire = `Vous n'avez pas répondu au défi de <strong>${echapperHtml(challengerNom)}</strong> dans le délai imparti. Il est automatiquement clos.`;
    if (challenge.opponent_id) {
      await notifierJoueur(
        challenge.opponent_id,
        {
          sujet: `Le défi de ${challengerNom} a expiré`,
          titre: "Défi expiré",
          messageHtml: messageAdversaire,
          url: `${(await siteOrigin())}/challenges`,
          cta: "Voir mes défis",
        },
        dryRun
      );
    } else if (challenge.invited_email) {
      await sendPlayerEmail(
        challenge.invited_email,
        `Le défi de ${challengerNom} a expiré`,
        emailTemplate("Défi expiré", messageAdversaire, `${(await siteOrigin())}/challenges`, "Voir mes défis"),
        dryRun
      );
    }
  }

  return expires.length;
}
