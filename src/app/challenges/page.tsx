import Link from "next/link";
import { createClient, utilisateurCourant } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  acceptChallenge,
  cancelChallenge,
  getActiveChallengeMatchesInfo,
  refuseChallenge,
} from "@/lib/challenges";
import {
  annulerDefiAccepte,
  annulerPropositionMatch,
  contreProposer,
  mettreEnLitige,
  proposerScore,
  validerScore,
} from "@/lib/matches";
import { scoreInviteAffiche } from "@/lib/match-invite";
import { formatDate, formatElo, libelleDelaiRestant, nomAffiche, resultatBadge } from "@/lib/format";
import { masquerEmail } from "@/lib/invite-email";
import { getInvitationsEnAttente, urlInvitation } from "@/lib/invitations";
import { InvitationLinkBox } from "@/components/invitation-link-box";
import { getPublicProfiles } from "@/lib/public-profiles";
import {
  FORMAT_JEU_PAR_DEFAUT,
  libelleFormatJeu,
  scoreDuPointDeVue,
  vainqueurAbandon,
  vainqueurScore,
  type FormatJeu,
} from "@/lib/score";
import { ScoreEntryForm } from "@/components/score-entry-form";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { Avatar } from "@/components/avatar";
import { DisputeMatchButton } from "@/components/dispute-match-button";
import { AnnulerDefiAccepteButton } from "@/components/annuler-defi-accepte-button";

async function accepter(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const challengeId = String(formData.get("challenge_id"));
  try {
    await acceptChallenge(challengeId, user.id);
  } catch (error) {
    // Erreur métier attendue (ex. limite de matchs en attente de résultat
    // atteinte) : affichée sur la page plutôt que de laisser planter le
    // rendu du Server Action, même logique que /challenges/new.
    const message = error instanceof Error ? error.message : "Impossible d'accepter ce défi.";
    redirect(`/challenges?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath("/challenges");
}

async function refuser(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await refuseChallenge(String(formData.get("challenge_id")), user.id);
  revalidatePath("/challenges");
}

async function annuler(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await cancelChallenge(String(formData.get("challenge_id")), user.id);
  revalidatePath("/challenges");
}

/** Défi déjà accepté, sans score : l'un ou l'autre joueur retire le match. */
async function annulerAccepte(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  try {
    await annulerDefiAccepte(String(formData.get("match_id")), user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible d'annuler ce défi.";
    redirect(`/challenges?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath("/challenges");
  revalidatePath("/");
}

async function annulerProposition(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  try {
    await annulerPropositionMatch(String(formData.get("proposal_id")), user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible d'annuler cette invitation.";
    redirect(`/challenges?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath("/challenges");
}

/** Premier joueur à saisir un score pour ce match — l'adversaire valide,
 * conteste ou met en litige depuis "Score à valider". Le vainqueur est
 * désigné explicitement dans le formulaire ("Qui a gagné ?"), jamais présumé
 * être celui qui saisit. */
async function proposer(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const score = String(formData.get("score") ?? "").trim();
  if (!score) return;
  const vainqueurId = formData.get("vainqueur_id");
  const abandonParId = formData.get("abandon_par_id");
  const dateJouee = formData.get("date_jouee");
  const message = formData.get("message");
  const formatJeu = formData.get("format_jeu");
  await proposerScore(
    String(formData.get("match_id")),
    user.id,
    score,
    vainqueurId ? String(vainqueurId) : null,
    abandonParId ? String(abandonParId) : null,
    dateJouee ? String(dateJouee) : null,
    message ? String(message) : null,
    formatJeu ? (String(formatJeu) as FormatJeu) : null,
    formData.get("troisieme_set_super_tie_break") === "1"
  );
  revalidatePath("/challenges");
}

async function valider(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await validerScore(String(formData.get("match_id")), user.id);
  revalidatePath("/challenges");
}

async function contreProposerAction(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const score = String(formData.get("score") ?? "").trim();
  if (!score) return;
  const vainqueurId = formData.get("vainqueur_id");
  const abandonParId = formData.get("abandon_par_id");
  const dateJouee = formData.get("date_jouee");
  const message = formData.get("message");
  await contreProposer(
    String(formData.get("match_id")),
    user.id,
    score,
    vainqueurId ? String(vainqueurId) : null,
    abandonParId ? String(abandonParId) : null,
    dateJouee ? String(dateJouee) : null,
    message ? String(message) : null,
    formData.get("troisieme_set_super_tie_break") === "1"
  );
  revalidatePath("/challenges");
}

async function litige(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await mettreEnLitige(String(formData.get("match_id")), user.id);
  revalidatePath("/challenges");
}

export const metadata = { robots: { index: false, follow: false } };

export default async function ChallengesPage(props: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const user = await utilisateurCourant();
  if (!user) redirect("/login?next=%2Fchallenges");

  const [
    { data: recus },
    { data: envoyes },
    { data: aValider },
    { data: aJouer },
    [{ count: victoiresCount }, { count: defaitesCount }, { data: derniersMatchs }],
    mesMatchsActifs,
    invitationsParDefi,
    { data: propositionsMatch },
  ] = await Promise.all([
    supabase
      .from("challenges")
      .select("id, expires_at, distance_km, challenger_id, message")
      .eq("opponent_id", user.id)
      .eq("statut", "pending")
      .order("expires_at", { ascending: true }),
    supabase
      .from("challenges")
      .select("id, statut, expires_at, opponent_id, match_id, message, invited_email")
      .eq("challenger_id", user.id)
      .in("statut", ["pending", "accepted"])
      .order("created_at", { ascending: false }),
    supabase
      .from("matches")
      .select(
        "id, score_propose, nb_rappels_envoyes, propose_par_id, joueur1_id, joueur2_id, abandon_par_id, challenge_id, tournament_id, date_jouee, format_jeu, tournament:tournament_id(format_jeu)"
      )
      .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
      .in("statut", ["en_attente", "contre_proposition"])
      .not("score_propose", "is", null)
      .neq("propose_par_id", user.id),
    supabase
      .from("matches")
      .select("id, joueur1_id, joueur2_id, challenge_id, tournament:tournament_id(nom, format_jeu)")
      .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
      .eq("statut", "en_attente")
      .is("score_propose", null),
    Promise.all([
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
        .in("statut", ["valide", "valide_auto"])
        .eq("vainqueur_id", user.id),
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
        .in("statut", ["valide", "valide_auto"])
        .not("vainqueur_id", "is", null)
        .neq("vainqueur_id", user.id),
      supabase
        .from("matches")
        .select(
          "id, joueur1_id, joueur2_id, statut, score_propose, vainqueur_id, abandon_par_id, updated_at, date_jouee, format_jeu, tournament:tournament_id(format_jeu)"
        )
        .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
        .in("statut", ["valide", "valide_auto", "en_attente", "contre_proposition"])
        .not("score_propose", "is", null)
        .order("updated_at", { ascending: false })
        .limit(5),
    ]),
    // Plafond de 3 matchs actifs : désactive « Accepter » avant le clic.
    // Le contrôle bloquant reste dans acceptChallenge.
    getActiveChallengeMatchesInfo(user.id),
    getInvitationsEnAttente(user.id, "challenge"),
    supabase
      .from("match_proposals")
      .select(
        "id, invited_email, score_propose, vainqueur_est_auteur, abandon_par, date_jouee, format_jeu, message_score, expires_at"
      )
      .eq("auteur_id", user.id)
      .eq("statut", "en_attente")
      .order("expires_at", { ascending: true }),
  ]);

  // Les messages personnels ne sont pas dans les colonnes publiques de
  // `matches` : la RPC les renvoie uniquement aux participants/organisateur.
  const idsMessagesScore = (aValider ?? []).map((m: any) => m.id as string);
  const { data: messagesScore, error: erreurMessagesScore } = idsMessagesScore.length
    ? await supabase.rpc("lire_messages_score_match", { p_match_ids: idsMessagesScore })
    : { data: [] as { match_id: string; message_score: string }[], error: null };
  if (erreurMessagesScore) throw erreurMessagesScore;
  const lignesMessagesScore = (messagesScore ?? []) as { match_id: string; message_score: string }[];
  const messageScoreParMatch = new Map<string, string>(
    lignesMessagesScore.map((m) => [m.match_id, m.message_score])
  );

  // challenges.match_id n'est pas une vraie foreign key : pas d'embed
  // PostgREST, requête séparée + Map.
  const matchIds = (envoyes ?? []).map((c: any) => c.match_id).filter(Boolean);
  const eloIds = [...(recus ?? []).map((c: any) => c.challenger_id), ...(envoyes ?? []).map((c: any) => c.opponent_id)];
  const [{ data: matchesData }, challengeursList, profils, { data: eloData }] = await Promise.all([
    matchIds.length > 0
      ? supabase.from("matches").select("id, statut, score_propose, vainqueur_id").in("id", matchIds)
      : Promise.resolve({
          data: [] as { id: string; statut: string; score_propose: string | null; vainqueur_id: string | null }[],
        }),
    Promise.all(
      [...new Set((recus ?? []).map((c: any) => c.challenger_id as string))].map(
        async (challengerId) => [challengerId, await getActiveChallengeMatchesInfo(challengerId)] as const
      )
    ),
    getPublicProfiles([
      user.id,
      ...(recus ?? []).map((c: any) => c.challenger_id),
      ...(envoyes ?? []).map((c: any) => c.opponent_id),
      ...(aValider ?? []).flatMap((m: any) => [m.propose_par_id, m.joueur1_id, m.joueur2_id]),
      ...(aJouer ?? []).flatMap((m: any) => [m.joueur1_id, m.joueur2_id]),
      ...(derniersMatchs ?? []).flatMap((m: any) => [m.joueur1_id, m.joueur2_id]),
    ]),
    eloIds.length > 0
      ? supabase.from("sport_profiles").select("user_id, elo_rating").eq("sport", "tennis").in("user_id", eloIds)
      : Promise.resolve({ data: [] as { user_id: string; elo_rating: number }[] }),
  ]);
  const matchParId = new Map((matchesData ?? []).map((m: any) => [m.id, m]));
  const challengeursActifs = new Map(challengeursList);
  const eloParUserId = new Map((eloData ?? []).map((p: any) => [p.user_id, Number(p.elo_rating)]));

  const totalMatchsTermines = (victoiresCount ?? 0) + (defaitesCount ?? 0);
  const pctVictoire = totalMatchsTermines > 0 ? Math.round(((victoiresCount ?? 0) / totalMatchsTermines) * 100) : 0;
  const envoyesEnAttente = (envoyes ?? []).filter((c: any) => c.statut === "pending").length;

  // Un match déjà terminé (score validé, ou défi accepté ensuite annulé) ne
  // reste pas ici. Le résultat vit dans "Mes derniers matchs" ; une
  // annulation n'a plus rien à afficher dans cette liste.
  const envoyesActifs = (envoyes ?? []).filter((c: any) => {
    const match = c.match_id ? matchParId.get(c.match_id) : undefined;
    return !(match?.statut === "valide" || match?.statut === "valide_auto" || match?.statut === "annule");
  });

  return (
    <div className="page page--narrow">
      <div className="page-head page-head--tight">
        <h1 className="page-title">Défis</h1>
        <div className="slots-label">
          Défis envoyés
          <span className="slots">
            {[0, 1, 2].map((i) => (
              <span key={i} className={i < envoyesEnAttente ? "used" : undefined} />
            ))}
          </span>
          {envoyesEnAttente}/3
          <Link href="/challenges/new" className="pill pill--accent pill--sm">
            + Lancer un défi
          </Link>
          <Link href="/challenges/new-match" className="pill pill--outline pill--sm">
            + Match déjà joué
          </Link>
        </div>
      </div>
      <p className="page-intro">
        3 défis en attente et 3 matchs en cours maximum, simultanément. Sans réponse sous 72 h, le
        défi est refusé automatiquement. Déjà joué sans passer par un défi ?{" "}
        <Link href="/challenges/new-match">Déclarez le match</Link> pour qu&apos;il compte dans le
        classement ELO.
      </p>

      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}

      <div className="card winrate-card section-gap">
        {totalMatchsTermines > 0 ? (
          <>
            <div className="winrate-ring-wrap">
              <svg viewBox="0 0 120 120" className="winrate-ring">
                <circle cx="60" cy="60" r="52" fill="none" stroke="var(--primary-soft)" strokeWidth="12" />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${(pctVictoire / 100) * 2 * Math.PI * 52} ${2 * Math.PI * 52}`}
                  transform="rotate(-90 60 60)"
                />
              </svg>
              <div className="winrate-value">
                {pctVictoire}%<span className="sub">victoires</span>
              </div>
            </div>
            <div className="winrate-stats">
              <div className="stat-tile">
                <div className="stat-value" style={{ color: "var(--up)" }}>
                  {victoiresCount ?? 0}
                </div>
                <div className="eyebrow stat-label">Victoire{(victoiresCount ?? 0) > 1 ? "s" : ""}</div>
              </div>
              <div className="stat-tile">
                <div className="stat-value" style={{ color: "var(--down)" }}>
                  {defaitesCount ?? 0}
                </div>
                <div className="eyebrow stat-label">Défaite{(defaitesCount ?? 0) > 1 ? "s" : ""}</div>
              </div>
            </div>
          </>
        ) : (
          <p className="text-note">Aucun match terminé pour le moment.</p>
        )}
      </div>

      <h2 className="list-heading">{(recus ?? []).length > 1 ? "Défis reçus" : "Défi reçu"}</h2>
      <div className="section-gap">
        {(recus ?? []).length === 0 && <p className="text-note">Aucun défi reçu pour le moment.</p>}
        {(recus ?? []).map((c: any) => {
          const challenger = profils.get(c.challenger_id);
          const nom = nomAffiche(challenger);
          const elo = eloParUserId.get(c.challenger_id) ?? null;
          const autresInfos = [
            challenger?.club ?? null,
            c.distance_km != null ? `${Math.round(c.distance_km)} km` : null,
          ].filter(Boolean);
          const challengerActifs = challengeursActifs.get(c.challenger_id);
          const moiAtCap = mesMatchsActifs.count >= mesMatchsActifs.max;
          const challengerAtCap = challengerActifs ? challengerActifs.count >= challengerActifs.max : false;
          return (
            <div key={c.id} className="card challenge-received">
              <Avatar url={challenger?.avatar_url} nom={nom} size={44} />
              <div className="cr-body">
                <div className="cr-name">
                  <PlayerHoverCard userId={c.challenger_id}>{nom}</PlayerHoverCard>
                  {(elo !== null || autresInfos.length > 0) && (
                    <span className="sub">
                      {" · "}
                      {elo !== null && (
                        <span
                          title={challenger?.classement_federal ? `Classement fédéral : ${challenger.classement_federal}` : undefined}
                        >
                          ELO {formatElo(elo)}
                        </span>
                      )}
                      {elo !== null && autresInfos.length > 0 && " · "}
                      {autresInfos.join(" · ")}
                    </span>
                  )}
                </div>
                <div className="countdown">⏱ Expire dans {libelleDelaiRestant(c.expires_at)}</div>
                {c.message && <div className="challenge-message">{c.message}</div>}
              </div>
              <div className="actions">
                {moiAtCap || challengerAtCap ? (
                  <span className="text-note" style={{ fontSize: 12.5 }}>
                    {moiAtCap
                      ? `Vous avez déjà ${mesMatchsActifs.max} matchs en attente de résultat.`
                      : `${nom} a déjà ${challengerActifs!.max} matchs en attente de résultat.`}{" "}
                    Terminez-en un pour pouvoir accepter.
                  </span>
                ) : (
                  <form action={accepter} className="form-inline">
                    <input type="hidden" name="challenge_id" value={c.id} />
                    <button className="pill pill--primary" type="submit">
                      Accepter
                    </button>
                  </form>
                )}
                <form action={refuser} className="form-inline">
                  <input type="hidden" name="challenge_id" value={c.id} />
                  <button className="pill pill--outline" type="submit">
                    Refuser
                  </button>
                </form>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="list-heading">Défis en attente de validation</h2>
      <div className="sent-grid section-gap">
        {envoyesActifs.length === 0 && <p className="text-note">Aucun défi envoyé en cours.</p>}
        {await Promise.all(envoyesActifs.map(async (c: any) => {
          const sansAdversaire = !c.opponent_id;
          const invitation = invitationsParDefi.get(c.id);
          const opponent = sansAdversaire ? undefined : profils.get(c.opponent_id);
          const elo = sansAdversaire ? null : eloParUserId.get(c.opponent_id) ?? null;
          const matchLie = c.match_id ? matchParId.get(c.match_id) : undefined;
          const accepte = c.statut === "accepted";
          const accepteAnnulable =
            accepte && matchLie?.statut === "en_attente" && !matchLie?.score_propose;

          let statutLabel: string;
          let statutBadge: string;
          let autreInfo: string;
          if (accepte) {
            statutLabel = "Accepté";
            statutBadge = "badge--accent";
            autreInfo = "Match à planifier";
          } else if (sansAdversaire) {
            statutLabel = "En attente d'inscription";
            statutBadge = "badge--gray";
            autreInfo = `Expire dans ${libelleDelaiRestant(c.expires_at)}`;
          } else {
            statutLabel = "En attente";
            statutBadge = "badge--gray";
            autreInfo = `Réponse attendue sous ${libelleDelaiRestant(c.expires_at)}`;
          }

          return (
            <div key={c.id} className="card sent-card">
              <div className="card-head-row">
                <div className="sent-name">
                  {sansAdversaire
                    ? invitation?.invited_email
                      ? masquerEmail(invitation.invited_email)
                      : "Lien d'invitation"
                    : (
                      <PlayerHoverCard userId={c.opponent_id}>{nomAffiche(opponent)}</PlayerHoverCard>
                    )}
                </div>
                <span className={`badge ${statutBadge}`}>{statutLabel}</span>
              </div>
              <div className="sent-meta">
                {elo !== null && (
                  <span title={opponent?.classement_federal ? `Classement fédéral : ${opponent.classement_federal}` : undefined}>
                    ELO {formatElo(elo)}
                  </span>
                )}
                {elo !== null && autreInfo && " · "}
                {autreInfo}
              </div>
              {c.message && <div className="challenge-message">{c.message}</div>}
              {sansAdversaire && invitation && (
                <InvitationLinkBox link={await urlInvitation(invitation.token)} title="Invitation à un défi Openranking" />
              )}
              {c.statut === "pending" && (
                <form action={annuler} className="form-inline">
                  <input type="hidden" name="challenge_id" value={c.id} />
                  <button className="btn-link" type="submit">
                    Annuler le défi
                  </button>
                </form>
              )}
              {accepteAnnulable && (
                <AnnulerDefiAccepteButton matchId={c.match_id} action={annulerAccepte} />
              )}
            </div>
          );
        }))}
      </div>

      {(propositionsMatch ?? []).length > 0 && (
        <>
          <h2 className="list-heading">Invitations de match en attente</h2>
          <div className="sent-grid section-gap">
            {(propositionsMatch ?? []).map((p) => {
              const scoreAffiche = scoreInviteAffiche(p.score_propose, p.vainqueur_est_auteur);
              return (
                <div key={p.id} className="card sent-card">
                  <div className="card-head-row">
                    <div className="sent-name">{masquerEmail(p.invited_email)}</div>
                    <span className="badge badge--gray">En attente d&apos;inscription</span>
                  </div>
                  <div className="sent-meta">
                    <span className="score-nowrap">{scoreAffiche}</span>
                    {" · "}
                    Expire dans {libelleDelaiRestant(p.expires_at)}
                    {p.date_jouee ? ` · ${formatDate(p.date_jouee)}` : ""}
                  </div>
                  {p.message_score && <div className="challenge-message">{p.message_score}</div>}
                  <form action={annulerProposition} className="form-inline">
                    <input type="hidden" name="proposal_id" value={p.id} />
                    <button className="btn-link" type="submit">
                      Annuler l&apos;invitation
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h2 className="list-heading">Score à valider</h2>
      <div className="section-gap">
        {(aValider ?? []).length === 0 && <p className="text-note">Aucun score en attente de validation.</p>}
        {(aValider ?? []).map((m: any) => {
          const formatJeu = m.format_jeu ?? m.tournament?.format_jeu ?? FORMAT_JEU_PAR_DEFAUT;
          const vainqueurId = m.abandon_par_id
            ? vainqueurAbandon(m.abandon_par_id, m.joueur1_id, m.joueur2_id)
            : vainqueurScore(m.score_propose, m.joueur1_id, m.joueur2_id, formatJeu);
          const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
          // Toujours affiché du point de vue du vainqueur, quel que soit le
          // joueur qui consulte (cf. AGENTS.md, convention 2026-07-30).
          const scoreAffiche = vainqueurId
            ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === vainqueurId)
            : m.score_propose;
          return (
            <div key={m.id} className="card card--primary score-card">
              <div className="score-row">
                <div>
                  <div className="score-title">
                    <PlayerHoverCard userId={m.propose_par_id}>{nomAffiche(profils.get(m.propose_par_id))}</PlayerHoverCard>{" "}
                    a saisi un score
                    {!m.challenge_id && !m.tournament_id && (
                      // badge--accent (pas badge--gray) : ce badge s'affiche sur
                      // .score-card, qui est un .card--primary à fond vert foncé
                      // — badge--gray (texte gris clair) y serait quasi invisible,
                      // même piège que .btn-link/.btn-link-light documenté dans
                      // AGENTS.md.
                      <span className="badge badge--accent" style={{ marginLeft: 8 }}>
                        Match déclaré
                      </span>
                    )}
                  </div>
                  <div className="score-value">
                    <span className="score-nowrap">{scoreAffiche}</span>{" "}
                    <span className="sub">
                      — victoire de{" "}
                      {vainqueurId ? (
                        <PlayerHoverCard userId={vainqueurId}>{nomAffiche(profils.get(vainqueurId))}</PlayerHoverCard>
                      ) : (
                        nomAffiche(undefined)
                      )}
                      {m.abandon_par_id ? " (abandon)" : ""}
                    </span>
                  </div>
                  <div className="score-note">
                    {m.date_jouee && <>Match joué le {formatDate(m.date_jouee)} — </>}
                    {m.nb_rappels_envoyes > 0
                      ? "Rappel envoyé — sans réaction sous 72h, le score sera validé automatiquement."
                      : "Sans réaction sous 72h, le score sera validé automatiquement."}
                  </div>
                  {m.format_jeu === "deux_sets_gagnants_super_tie_break" &&
                    m.tournament?.format_jeu !== "deux_sets_gagnants_super_tie_break" && (
                      <div className="score-note">3e set joué en super tie-break, d&apos;un commun accord.</div>
                    )}
                  {messageScoreParMatch.get(m.id) && <div className="score-message">{messageScoreParMatch.get(m.id)}</div>}
                </div>
                <div className="actions">
                  <form action={valider} className="form-inline">
                    <input type="hidden" name="match_id" value={m.id} />
                    <button className="pill pill--accent" type="submit">
                      Valider
                    </button>
                  </form>
                  <details className="counter">
                    <summary className="pill pill--glass">Contre-proposer</summary>
                    <ScoreEntryForm
                      matchId={m.id}
                      action={contreProposerAction}
                      joueur1={{ id: m.joueur1_id, nom: nomAffiche(profils.get(m.joueur1_id)) }}
                      joueur2={{ id: m.joueur2_id, nom: nomAffiche(profils.get(m.joueur2_id)) }}
                      submitLabel="Envoyer"
                      buttonClassName="pill pill--glass"
                      formatJeu={m.tournament?.format_jeu ?? formatJeu}
                      exceptionSuperTieBreak={m.tournament?.format_jeu === FORMAT_JEU_PAR_DEFAUT}
                      superTieBreakInitial={m.format_jeu === "deux_sets_gagnants_super_tie_break"}
                    />
                  </details>
                  <DisputeMatchButton matchId={m.id} action={litige} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <h2 id="matchs-a-jouer" className="list-heading">Mes matchs à jouer</h2>
      <div className="section-gap">
        {(aJouer ?? []).length === 0 && <p className="text-note">Aucun match à jouer pour le moment.</p>}
        {(aJouer ?? []).map((m: any) => {
          const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
          return (
            <div key={m.id} className="card" style={{ marginBottom: 14 }}>
              <div className="card-head-row">
                <div className="score-title">
                  vs <PlayerHoverCard userId={adversaireId}>{nomAffiche(profils.get(adversaireId))}</PlayerHoverCard>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {m.challenge_id && <AnnulerDefiAccepteButton matchId={m.id} action={annulerAccepte} />}
                  {m.tournament && <span className="badge badge--gray">{m.tournament.nom}</span>}
                  {!m.tournament && !m.challenge_id && <span className="badge badge--gray">Match déclaré</span>}
                </div>
              </div>
              <div style={{ marginTop: 10 }}>
                <ScoreEntryForm
                  matchId={m.id}
                  action={proposer}
                  joueur1={{ id: m.joueur1_id, nom: nomAffiche(profils.get(m.joueur1_id)) }}
                  joueur2={{ id: m.joueur2_id, nom: nomAffiche(profils.get(m.joueur2_id)) }}
                  submitLabel="Enregistrer le résultat"
                  formatJeu={m.tournament?.format_jeu ?? FORMAT_JEU_PAR_DEFAUT}
                  formatJeuModifiable={!m.tournament}
                  exceptionSuperTieBreak={m.tournament?.format_jeu === FORMAT_JEU_PAR_DEFAUT}
                />
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="list-heading">Mes derniers matchs</h2>
      <div className="section-gap">
        {(derniersMatchs ?? []).length === 0 && (
          <p className="text-note">Aucun match pour le moment.</p>
        )}
        {(derniersMatchs ?? []).map((m: any) => {
          const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
          const abandon = Boolean(m.abandon_par_id);
          const formatJeu = m.format_jeu ?? m.tournament?.format_jeu ?? FORMAT_JEU_PAR_DEFAUT;
          // Un match terminé lit son vainqueur déjà figé (jamais recalculé,
          // cf. AGENTS.md) ; un match encore en attente de validation n'a pas
          // de vainqueur_id posé, donc on le dérive du score proposé — même
          // calcul que "Score à valider" plus haut, résultat provisoire.
          const enAttenteValidation = m.statut === "en_attente" || m.statut === "contre_proposition";
          const vainqueurId = enAttenteValidation
            ? abandon
              ? vainqueurAbandon(m.abandon_par_id, m.joueur1_id, m.joueur2_id)
              : vainqueurScore(m.score_propose, m.joueur1_id, m.joueur2_id, formatJeu)
            : m.vainqueur_id;
          const victoire = vainqueurId === user.id;
          // Toujours affiché du point de vue du vainqueur, quel que soit le
          // joueur qui consulte son palmarès (cf. AGENTS.md, convention
          // 2026-07-30) — le badge V/D(+a) porte le résultat individuel.
          const scoreAffiche = vainqueurId
            ? scoreDuPointDeVue(m.score_propose, m.joueur1_id === vainqueurId)
            : m.score_propose;
          return (
            <div key={m.id} className="card recent-match-card">
              <div className="card-head-row">
                <div className="sent-name">
                  vs <PlayerHoverCard userId={adversaireId}>{nomAffiche(profils.get(adversaireId))}</PlayerHoverCard>
                </div>
                {enAttenteValidation ? (
                  <span
                    className="badge badge--gray"
                    title="Score proposé, en attente de validation par l'adversaire — pas encore comptabilisé au classement ELO"
                  >
                    ⏳ En attente
                  </span>
                ) : (
                  <span
                    className={`badge ${victoire ? "badge--accent" : "badge--gray"}`}
                    title={`${victoire ? "Victoire" : "Défaite"}${abandon ? " par abandon" : ""}`}
                  >
                    {resultatBadge(victoire, abandon)}
                  </span>
                )}
              </div>
              <div className="sent-meta">
                <span className="score-nowrap">{scoreAffiche}</span> · {formatDate(m.date_jouee ?? m.updated_at)} ·{" "}
                {libelleFormatJeu(formatJeu)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
