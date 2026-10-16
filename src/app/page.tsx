import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fenetreClassement, getProximite, lireHistoriqueElo, lireRangClassement } from "@/lib/classement";
import { hrefClassement, lirePage, nbPages, offsetCentre, TAILLE_PAGE_ACCUEIL, tranche } from "@/lib/classement-page";
import { PaginationClassement } from "@/components/pagination-classement";
import { deltaDepuisHistorique } from "@/lib/elo";
import { RankingTable } from "@/components/ranking-table";
import { FiltresRayon } from "@/components/filtres-rayon";
import { rayonKm } from "@/lib/geo";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { acceptChallenge, refuseChallenge } from "@/lib/challenges";
import { annulerDefiAccepte } from "@/lib/matches";
import { AnnulerDefiAccepteButton } from "@/components/annuler-defi-accepte-button";
import { getPublicProfiles } from "@/lib/public-profiles";
import { canonique } from "@/lib/seo";
import {
  formatDelta,
  formatElo,
  formatPeriode,
  jourAbrege,
  libelleDelaiRestant,
  nomAffiche,
} from "@/lib/format";

export const metadata = canonique("/");

/** Polyline de l'historique ELO, projetée dans le viewBox 200×60 du design. */
function sparklinePoints(values: number[]): string {
  const w = 200;
  const h = 60;
  const pad = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((v, i) => {
      const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * w;
      const y = h - pad - ((v - min) / span) * (h - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** Accepter/refuser en un clic depuis la carte "Mes défis" de l'accueil —
 * même logique que accepter()/refuser() sur /challenges, mais redirige vers
 * "/" (avec ?erreur= en cas de limite de matchs atteinte, cf. AGENTS.md). */
async function accepterDepuisAccueil(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const challengeId = String(formData.get("challenge_id"));
  try {
    await acceptChallenge(challengeId, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible d'accepter ce défi.";
    redirect(`/?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath("/");
}

async function refuserDepuisAccueil(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await refuseChallenge(String(formData.get("challenge_id")), user.id);
  revalidatePath("/");
}

/** Défi déjà accepté, sans score : l'un ou l'autre joueur le retire depuis
 * la carte « Mes défis ». */
async function annulerDefiAccepteDepuisAccueil(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  try {
    await annulerDefiAccepte(String(formData.get("match_id")), user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossible d'annuler ce défi.";
    redirect(`/?erreur=${encodeURIComponent(message)}`);
  }
  revalidatePath("/");
  revalidatePath("/challenges");
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: { erreur?: string; rayon?: string; page?: string };
}) {
  const supabase = createClient();
  let user = null;
  try {
    const {
      data: { user: fetchedUser },
    } = await supabase.auth.getUser();
    user = fetchedUser;
  } catch {
    // Session invalide/expirée non rafraîchissable ici (cf. middleware.ts) —
    // on dégrade en "non connecté" plutôt que de planter toute la page.
  }

  const rayon = rayonKm(searchParams.rayon);
  const autour = rayon != null;
  const page = lirePage(searchParams.page);
  const pageRayon = page ?? 1;
  // Rang avant la liste : sans ?page=, la fenêtre se cale pour le placer au centre.
  let monRang: number | null = user && !autour ? await lireRangClassement(user.id) : null;
  const classement = autour
    ? null
    : await fenetreClassement({ rang: monRang, page, taille: TAILLE_PAGE_ACCUEIL });
  if (classement && page != null && page > nbPages(classement.total, TAILLE_PAGE_ACCUEIL)) {
    redirect(hrefClassement("/", nbPages(classement.total, TAILLE_PAGE_ACCUEIL), null, { pageUneExplicite: monRang != null }));
  }
  const lignes = classement?.lignes ?? [];
  const hasHistory = classement?.hasHistory ?? false;
  const proximite = rayon && user ? await getProximite(rayon) : null;
  const lignesProximite = proximite?.ok ? proximite.lignes : [];
  if (autour && proximite?.ok && pageRayon > nbPages(lignesProximite.length, TAILLE_PAGE_ACCUEIL)) {
    redirect(hrefClassement("/", nbPages(lignesProximite.length, TAILLE_PAGE_ACCUEIL), rayon));
  }
  const lignesRayon = tranche(lignesProximite, pageRayon, TAILLE_PAGE_ACCUEIL);
  const offsetCentreJoueur =
    monRang != null && classement ? offsetCentre(monRang, TAILLE_PAGE_ACCUEIL, classement.total) : null;

  // Données personnelles (rangée héros) — uniquement si connecté
  let prenom: string | null = null;
  let monProfil: { profileId: string; elo: number; k: number; matchs: number } | null = null;
  let monHisto: number[] = [];
  let monPoints: { elo: number; eloAvant: number | null }[] = [];
  let defisEnvoyes: any[] = [];
  let defisRecus: any[] = [];
  let rencontres: any[] = [];
  let matchsEnValidation: any[] = [];
  let propositionsMatch: { id: string; invited_email: string; expires_at: string; score_propose: string; vainqueur_est_auteur: boolean }[] = [];
  let profils = new Map<string, { pseudo: string; prenom: string | null; nom: string | null }>();

  let monClassementFederal: string | null = null;
  if (user) {
    const { data: moi } = await supabase
      .from("users")
      .select("pseudo, prenom, classement_federal")
      .eq("id", user.id)
      .maybeSingle();
    prenom = moi?.prenom ?? moi?.pseudo ?? "joueur";
    monClassementFederal = moi?.classement_federal ?? null;

    if (autour) monRang = await lireRangClassement(user.id);

    const { data: p } = await supabase
      .from("sport_profiles")
      .select("id, elo_rating, elo_k_factor, nb_matchs_joues")
      .eq("user_id", user.id)
      .eq("sport", "tennis")
      .maybeSingle();
    if (p) {
      monProfil = {
        profileId: p.id,
        elo: Number(p.elo_rating),
        k: Number(p.elo_k_factor),
        matchs: p.nb_matchs_joues,
      };
    }

    if (monProfil) {
      monPoints = (await lireHistoriqueElo(supabase, [monProfil.profileId])).slice(-12);
      monHisto = monPoints.map((point) => point.elo);
    }

    // Défis envoyés encore en attente de réponse : les lignes elles-mêmes,
    // pas seulement leur nombre — la carte "Mes défis" les liste maintenant
    // à côté des défis reçus. Le plafond étant de 3 (cf. AGENTS.md), la
    // liste tient aussi lieu de compteur pour les pastilles.
    const { data: envoyes } = await supabase
      .from("challenges")
      .select("id, expires_at, opponent_id, message")
      .eq("challenger_id", user.id)
      .eq("statut", "pending")
      .order("expires_at", { ascending: true });
    defisEnvoyes = envoyes ?? [];

    const { data: propsMatch } = await supabase
      .from("match_proposals")
      .select("id, invited_email, expires_at, score_propose, vainqueur_est_auteur")
      .eq("auteur_id", user.id)
      .eq("statut", "en_attente")
      .order("expires_at", { ascending: true });
    propositionsMatch = propsMatch ?? [];

    const { data: recus } = await supabase
      .from("challenges")
      .select("id, expires_at, challenger_id, message")
      .eq("opponent_id", user.id)
      .eq("statut", "pending")
      .order("expires_at", { ascending: true })
      .limit(3);
    defisRecus = recus ?? [];

    const { data: matchs } = await supabase
      .from("matches")
      .select("id, statut, joueur1_id, joueur2_id, challenge_id, tournament:tournament_id(nom, date_debut)")
      .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
      .eq("statut", "en_attente")
      .is("score_propose", null)
      .order("created_at", { ascending: true })
      .limit(3);
    rencontres = matchs ?? [];

    // Matchs de défi/déclarés (hors tournoi) dont un score est déjà en jeu
    // (proposé, contre-proposé, ou en litige) : ce sont exactement les
    // statuts comptés comme "actifs" par getActiveChallengeMatchesInfo
    // (cf. challenges.ts), donc ceux qui bloquent un nouveau défi avec le
    // même adversaire — mais avant ce correctif ils n'apparaissaient nulle
    // part sur l'accueil (ni `rencontres` ci-dessus, qui exclut tout match
    // dont un score est déjà proposé, ni `matchsDefiAJouer` plus bas, qui ne
    // couvre que les matchs sans score). Résultat : un joueur pouvait voir
    // "Vous avez déjà un défi ou un match en cours avec ce joueur" au moment
    // de tenter un nouveau défi sans jamais avoir vu ce match nulle part sur
    // l'accueil. `litige` a toujours un score proposé (on ne peut mettre en
    // litige qu'un score déjà soumis), donc `score_propose is not null`
    // couvre les trois statuts sans requête séparée.
    const { data: enValidation } = await supabase
      .from("matches")
      .select("id, statut, joueur1_id, joueur2_id, propose_par_id")
      .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`)
      .is("tournament_id", null)
      .in("statut", ["en_attente", "contre_proposition", "litige"])
      .not("score_propose", "is", null)
      .order("updated_at", { ascending: false });
    matchsEnValidation = enValidation ?? [];

    // Lecture publique du pseudo/prénom/nom (challenger + adversaires) via
    // get_public_profiles : une jointure imbriquée classique sur
    // public.users renvoie null pour quiconque n'est pas soi-même (RLS
    // self-only, cf. AGENTS.md) — produisait déjà "Joueur vous défie" et "vs
    // Joueur" ici avant d'être corrigé.
    profils = await getPublicProfiles([
      ...defisRecus.map((c: any) => c.challenger_id),
      ...defisEnvoyes.map((c: any) => c.opponent_id),
      ...rencontres.flatMap((m: any) => [m.joueur1_id, m.joueur2_id]),
      ...matchsEnValidation.flatMap((m: any) => [m.joueur1_id, m.joueur2_id]),
    ]);
  }

  const monDelta = deltaDepuisHistorique(monPoints);

  // Matchs nés d'un défi accepté mais jamais joué (sous-ensemble de
  // `rencontres`, qui couvre aussi les matchs de tournoi) : ils n'avaient
  // jusqu'ici aucune trace sur l'accueil dans la carte "Mes défis" (seuls les
  // défis encore "pending" y étaient listés) alors qu'ils bloquent tout
  // nouveau défi avec le même adversaire (cf. règle anti-double-engagement,
  // AGENTS.md) — d'où la confusion possible pour un joueur ne les retrouvant
  // que dans "Prochaines rencontres" ou "Mes matchs à jouer" sur /challenges.
  const matchsDefiAJouer = rencontres.filter((m: any) => m.challenge_id);

  // Tournois en cours (colonne droite) — un tournoi privé n'est visible que
  // pour son organisateur ou un participant (inscrit ou invité) ; un joueur
  // invité par email sans compte n'a de toute façon aucun user_id à filtrer
  // ici, son seul chemin d'entrée est le lien reçu par email.
  const today = new Date().toISOString().slice(0, 10);
  let tournoisQuery = supabase
    .from("tournaments")
    .select(
      "id, nom, format, type, organisateur_id, date_debut, date_fin, max_participants, tournament_participants(count)"
    )
    .eq("sport", "tennis")
    .or(`date_fin.gte.${today},inscriptions_ouvertes.eq.true`)
    .order("created_at", { ascending: false })
    .limit(3);

  if (user) {
    const { data: mesParticipations } = await supabase
      .from("tournament_participants")
      .select("tournament_id")
      .eq("user_id", user.id)
      .neq("statut", "retire");
    const mesTournoiIds = (mesParticipations ?? []).map((p) => p.tournament_id);
    tournoisQuery = tournoisQuery.or(
      `type.eq.ouvert,organisateur_id.eq.${user.id}${
        mesTournoiIds.length ? `,id.in.(${mesTournoiIds.join(",")})` : ""
      }`
    );
  } else {
    tournoisQuery = tournoisQuery.eq("type", "ouvert");
  }

  const { data: tournois } = await tournoisQuery;

  // Compteurs globaux (bande "OpenRanking en chiffres") — comptes agrégés,
  // aucune identité de tournoi/défi exposée, donc pas de filtrage RLS
  // supplémentaire à faire ici (contrairement à la liste de tournois
  // ci-dessus, qui expose des tournois individuels). Le total de joueurs
  // exclut les comptes supprimés via la RPC count_active_players (cf.
  // supabase/schema.sql) — sport_profiles n'a pas de colonne is_deleted.
  const [
    { data: joueursCount },
    { count: defisRealisesCount },
    { count: defisEnCoursCount },
    { count: tournoisPublicsCount },
    { count: tournoisPrivesCount },
  ] = await Promise.all([
    supabase.rpc("count_active_players", { p_sport: "tennis" }),
    supabase
      .from("challenges")
      .select("id", { count: "exact", head: true })
      .eq("sport", "tennis")
      .eq("statut", "accepted"),
    supabase
      .from("challenges")
      .select("id", { count: "exact", head: true })
      .eq("sport", "tennis")
      .eq("statut", "pending"),
    supabase.from("tournaments").select("id", { count: "exact", head: true }).eq("sport", "tennis").eq("type", "ouvert"),
    supabase.from("tournaments").select("id", { count: "exact", head: true }).eq("sport", "tennis").eq("type", "prive"),
  ]);

  const annee = new Date().getFullYear();

  return (
    <div className="page page--wide">
      <div className="page-head">
        {/* Le visiteur non connecté reçoit un vrai titre porteur de sens (pour
            lui comme pour un moteur) : le H1 public était le mot "Bienvenue".
            Le joueur connecté garde son accueil personnalisé. */}
        <h1 className="page-title">
          {user ? `Bonjour, ${prenom}` : "Classement ELO du tennis amateur"}
        </h1>
        <div className="page-head-meta">Saison {annee} · Tennis</div>
      </div>

      {!user && (
        <p className="page-intro">
          Openranking classe les joueuses et joueurs de tennis amateur sur un ELO unique et
          transparent, calculé à partir des matchs réellement joués. Défiez un adversaire de votre
          niveau, saisissez le score à deux, et votre classement se met à jour automatiquement.
          C&apos;est gratuit et sans publicité.
        </p>
      )}

      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-tile">
          <div className="stat-value">{joueursCount ?? 0}</div>
          <div className="eyebrow stat-label">Joueurs OpenRanking</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{defisRealisesCount ?? 0}</div>
          <div className="eyebrow stat-label">Défis réalisés</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{defisEnCoursCount ?? 0}</div>
          <div className="eyebrow stat-label">Défis en cours</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{tournoisPublicsCount ?? 0}</div>
          <div className="eyebrow stat-label">Tournois publics</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{tournoisPrivesCount ?? 0}</div>
          <div className="eyebrow stat-label">Tournois privés</div>
        </div>
      </div>

      {/* Une seule grille : colonne principale (ELO + prochaines rencontres,
          puis le classement public) et colonne latérale (défis, tournois,
          transparence). Auparavant les trois cartes du haut vivaient dans une
          .hero-grid séparée qui les étirait toutes à la hauteur de la plus
          haute — "Mes défis", devenue longue depuis qu'elle liste les défis
          reçus ET envoyés : la carte ELO affichait son contenu en haut et
          laissait un grand vide dessous. Le modificateur --connecte n'est posé
          que pour un joueur connecté : il ne pilote que l'ordre d'empilement
          mobile, qui n'a de sens que quand les six cartes sont présentes. */}
      <div className={`main-grid${user ? " main-grid--connecte" : ""}`}>
        <div className="main-col">
          {user && (
            <div className="hero-grid">
              {/* Carte Mon ELO */}
              <div className="card card--primary elo-card">
                <div className="ring" aria-hidden="true" />
                <div className="eyebrow">Mon classement ELO</div>
                {monProfil ? (
                  <>
                    <div className="elo-value-row">
                      <span
                        className="elo-value"
                        title={monClassementFederal ? `Classement fédéral : ${monClassementFederal}` : undefined}
                      >
                        {formatElo(monProfil.elo)}
                      </span>
                      {monDelta !== null && monDelta !== 0 && (
                        <span className="elo-delta">{formatDelta(monDelta)}</span>
                      )}
                    </div>
                    {monHisto.length >= 2 && (
                      <svg className="elo-spark" viewBox="0 0 200 60" preserveAspectRatio="none">
                        <polyline
                          points={sparklinePoints(monHisto)}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                    <div className="elo-meta">
                      {monRang && <span>{monRang === 1 ? "1ᵉʳ" : `${monRang}ᵉ`} national</span>}
                      <span>
                        {monProfil.matchs} match{monProfil.matchs > 1 ? "s" : ""} joué
                        {monProfil.matchs > 1 ? "s" : ""}
                      </span>
                      <span>
                        K-factor <strong>{monProfil.k}</strong>
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="elo-meta">
                    <span>
                      Complétez votre <Link href="/profile" style={{ color: "#fff" }}>profil joueur</Link>{" "}
                      pour obtenir votre ELO initial.
                    </span>
                  </div>
                )}
              </div>

              {/* Carte Prochaines rencontres */}
              <div className="card stack-col">
                <div className="eyebrow">Prochaines rencontres</div>
                <div className="meet-list">
                  {rencontres.length === 0 && (
                    <div className="text-note">Aucune rencontre planifiée pour le moment.</div>
                  )}
                  {rencontres.map((m: any) => {
                    const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
                    const adversaire = profils.get(adversaireId);
                    const date = m.tournament?.date_debut ? new Date(m.tournament.date_debut) : null;
                    return (
                      <div key={m.id} className={`meet${date ? "" : " meet--dim"}`}>
                        <div className="date-block">
                          <div className="day">{date ? jourAbrege(date) : ""}</div>
                          <div className="num">{date ? date.getDate() : "—"}</div>
                        </div>
                        <div>
                          <div className="meet-title">
                            {m.tournament ? (
                              m.tournament.nom
                            ) : (
                              <>
                                Défi vs <PlayerHoverCard userId={adversaireId}>{nomAffiche(adversaire)}</PlayerHoverCard>
                              </>
                            )}
                          </div>
                          <div className="meet-meta">
                            {m.tournament ? (
                              <>
                                vs <PlayerHoverCard userId={adversaireId}>{nomAffiche(adversaire)}</PlayerHoverCard> · match de
                                poule
                              </>
                            ) : (
                              "À confirmer"
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>
          )}

          {/* Classement public, ou joueurs du rayon choisi. Le rayon remplace
              le classement ELO, il ne le filtre pas. */}
          <section className="card ranking-card">
            <div className="ranking-head">
              <h2 className="section-title">
                {autour ? `Joueurs dans un rayon de ${rayon} km` : "Classement public"}
              </h2>
              <Link href={autour ? `/classement?rayon=${rayon}` : "/classement"}>Classement complet →</Link>
            </div>
            <FiltresRayon base="/" rayon={rayon} connecte={!!user} className="ranking-filters" />
            {autour && !user && (
              <p className="text-note ranking-note">
                <Link href={`/login?next=${encodeURIComponent(`/?rayon=${rayon}`)}`}>Connectez-vous</Link> pour
                voir les joueurs autour de vous.
              </p>
            )}
            {autour && user && proximite && !proximite.ok && proximite.ancreManquante && (
              <p className="text-note ranking-note">
                Indiquez votre club ou votre code postal dans <Link href="/profile">votre profil</Link> pour
                voir les joueurs autour de vous.
              </p>
            )}
            {autour && user && proximite && !proximite.ok && !proximite.ancreManquante && (
              <p className="text-note ranking-note">Impossible de charger les joueurs autour de vous pour le moment.</p>
            )}
            {autour && user && proximite?.ok && proximite.lignes.length === 0 && (
              <p className="text-note ranking-note">
                Aucun joueur avec un lieu de jeu dans ce rayon. Élargissez la distance, ou attendez que d&apos;autres
                joueurs renseignent le leur.
              </p>
            )}
            {autour && user && proximite?.ok && lignesRayon.length > 0 && (
              <RankingTable lignes={lignesRayon} meUserId={user.id} hasHistory={proximite.hasHistory} />
            )}
            {autour && user && proximite?.ok && (
              <PaginationClassement
                offset={(pageRayon - 1) * TAILLE_PAGE_ACCUEIL}
                total={lignesProximite.length}
                taille={TAILLE_PAGE_ACCUEIL}
                base="/"
                rayon={rayon}
              />
            )}
            {!autour && <RankingTable lignes={lignes} meUserId={user?.id} hasHistory={hasHistory} />}
            {!autour && classement && (
              <PaginationClassement
                offset={classement.offset}
                total={classement.total}
                taille={TAILLE_PAGE_ACCUEIL}
                base="/"
                rayon={null}
                pageUneExplicite={monRang != null}
                retourPosition={
                  offsetCentreJoueur != null && classement.offset !== offsetCentreJoueur ? "/" : null
                }
              />
            )}
          </section>
        </div>

        <div className="side-col">
          {/* Carte Mes défis */}
          {user && (
            <div className="card stack-col">
              <div className="card-head-row">
                <div className="eyebrow">Mes défis</div>
                <div className="slots">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={i < defisEnvoyes.length ? "used" : undefined} />
                  ))}
                </div>
              </div>
              <div className="text-note">
                {defisEnvoyes.length > 0 ? (
                  <>
                    <strong>
                      {defisEnvoyes.length} défi{defisEnvoyes.length > 1 ? "s" : ""} sur 3
                    </strong>{" "}
                    en cours, envoyés simultanément au maximum.
                  </>
                ) : (
                  <>Aucun défi en cours. Vous pouvez en lancer jusqu&apos;à 3 simultanément.</>
                )}
              </div>
              {defisRecus.length > 0 && (
                <div className="stack-col">
                  <div className="eyebrow eyebrow--sub">À valider</div>
                  {defisRecus.map((defi: any) => {
                    const challenger = profils.get(defi.challenger_id);
                    const prenomChallenger = challenger?.prenom ?? challenger?.pseudo ?? "Un joueur";
                    return (
                      <div key={defi.id} className="challenge-inline">
                        <div>
                          <div className="name">
                            <PlayerHoverCard userId={defi.challenger_id}>{prenomChallenger}</PlayerHoverCard> vous défie
                          </div>
                          <div className="expiry">Expire dans {libelleDelaiRestant(defi.expires_at)}</div>
                          {defi.message && <div className="challenge-message">{defi.message}</div>}
                        </div>
                        <div className="icon-actions">
                          <form action={accepterDepuisAccueil}>
                            <input type="hidden" name="challenge_id" value={defi.id} />
                            <button
                              type="submit"
                              className="icon-btn icon-btn--accept"
                              aria-label={`Accepter le défi de ${prenomChallenger}`}
                              title="Accepter"
                            >
                              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                                <path
                                  d="M4 10.5L8 14.5L16 6"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </button>
                          </form>
                          <form action={refuserDepuisAccueil}>
                            <input type="hidden" name="challenge_id" value={defi.id} />
                            <button
                              type="submit"
                              className="icon-btn icon-btn--refuse"
                              aria-label={`Refuser le défi de ${prenomChallenger}`}
                              title="Refuser"
                            >
                              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                                <path
                                  d="M5 5L15 15M15 5L5 15"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </button>
                          </form>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Défis envoyés : ils n'apparaissaient nulle part sur l'accueil,
                  seul leur nombre était visible via les pastilles — l'adversaire
                  défié et le mot qu'on lui a laissé n'étaient lisibles que sur
                  /challenges. */}
              {propositionsMatch.length > 0 && (
                <div className="stack-col">
                  <div className="eyebrow eyebrow--sub">Scores envoyés</div>
                  {propositionsMatch.map((p) => (
                    <div key={p.id} className="challenge-inline challenge-inline--sent">
                      <div>
                        <div className="name">Score envoyé, en attente d&apos;inscription</div>
                        <div className="expiry">Expire dans {libelleDelaiRestant(p.expires_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {defisEnvoyes.length > 0 && (
                <div className="stack-col">
                  <div className="eyebrow eyebrow--sub">Envoyés</div>
                  {defisEnvoyes.map((defi: any) => {
                    const sansAdversaire = !defi.opponent_id;
                    const opponent = sansAdversaire ? undefined : profils.get(defi.opponent_id);
                    const prenomOpponent = opponent?.prenom ?? opponent?.pseudo ?? "Un joueur";
                    return (
                      <div key={defi.id} className="challenge-inline challenge-inline--sent">
                        <div>
                          <div className="name">
                            {sansAdversaire ? (
                              <>Invitation en attente d&apos;inscription</>
                            ) : (
                              <>
                                Vous défiez <PlayerHoverCard userId={defi.opponent_id}>{prenomOpponent}</PlayerHoverCard>
                              </>
                            )}
                          </div>
                          <div className="expiry">
                            {sansAdversaire
                              ? `Expire dans ${libelleDelaiRestant(defi.expires_at)}`
                              : `Réponse attendue sous ${libelleDelaiRestant(defi.expires_at)}`}
                          </div>
                          {defi.message && <div className="challenge-message">{defi.message}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Matchs de défi acceptés mais jamais joués : cf. matchsDefiAJouer
                  ci-dessus. L'un ou l'autre joueur peut annuler tant qu'aucun
                  score n'est saisi (annulerDefiAccepte). Sans score sous 30
                  jours (rappels à J+7/14/21/28/29/30, cf. runMatchNonJoueBatch
                  dans src/lib/matches.ts), le match est automatiquement annulé. */}
              {matchsDefiAJouer.length > 0 && (
                <div className="stack-col">
                  <div className="eyebrow eyebrow--sub">Matchs à jouer</div>
                  {matchsDefiAJouer.map((m: any) => {
                    const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
                    const adversaire = profils.get(adversaireId);
                    const prenomAdversaire = adversaire?.prenom ?? adversaire?.pseudo ?? "Un joueur";
                    return (
                      <div key={m.id} className="challenge-inline">
                        <div>
                          <div className="name">
                            Défi accepté avec{" "}
                            <PlayerHoverCard userId={adversaireId}>{prenomAdversaire}</PlayerHoverCard>
                          </div>
                          <div className="expiry">
                            <Link href="/challenges">Saisir le score →</Link>
                          </div>
                        </div>
                        <AnnulerDefiAccepteButton
                          matchId={m.id}
                          action={annulerDefiAccepteDepuisAccueil}
                          label="Annuler"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Matchs avec un score déjà en jeu (proposé, contre-proposé, ou
                  en litige) : cf. matchsEnValidation ci-dessus — c'est
                  précisément ce qui bloque un nouveau défi avec le même
                  adversaire (getActiveChallengeMatchesInfo), donc ça doit être
                  visible ici plutôt que de laisser le joueur découvrir le
                  blocage sans jamais voir le match en cause. */}
              {matchsEnValidation.length > 0 && (
                <div className="stack-col">
                  <div className="eyebrow eyebrow--sub">En cours de validation</div>
                  {matchsEnValidation.map((m: any) => {
                    const adversaireId = m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id;
                    const adversaire = profils.get(adversaireId);
                    const prenomAdversaire = adversaire?.prenom ?? adversaire?.pseudo ?? "Un joueur";
                    const enLitige = m.statut === "litige";
                    const jeDoisReagir = !enLitige && m.propose_par_id !== user.id;
                    return (
                      <div key={m.id} className="challenge-inline">
                        <div>
                          <div className="name">
                            Match {enLitige ? "en litige" : "à valider"} avec{" "}
                            <PlayerHoverCard userId={adversaireId}>{prenomAdversaire}</PlayerHoverCard>
                          </div>
                          <div className="expiry">
                            {enLitige ? (
                              "Litige en cours de résolution"
                            ) : jeDoisReagir ? (
                              <Link href="/challenges">Valider le score →</Link>
                            ) : (
                              "En attente de la validation de l'adversaire"
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <Link href="/challenges/new" className="cta cta--accent mt-auto">
                Lancer un défi
              </Link>
            </div>
          )}

          {/* Tournois en cours */}
          <section className="card stack-col">
            <div className="card-head-row">
              <h2 className="section-title section-title--sm">Tournois en cours</h2>
              <Link
                href="/tournaments"
                style={{ fontSize: 13, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
              >
                Tout voir →
              </Link>
            </div>
            {(tournois ?? []).length === 0 && (
              <div className="text-note">Aucun tournoi en cours.</div>
            )}
            {(tournois ?? []).map((t: any) => {
              const inscrits = t.tournament_participants?.[0]?.count ?? 0;
              const periode = formatPeriode(t.date_debut, t.date_fin);
              const ratio = t.max_participants
                ? Math.min(100, Math.round((inscrits / t.max_participants) * 100))
                : null;
              return (
                <div key={t.id} className="mini-tournoi">
                  <div className="card-head-row">
                    <Link href={`/tournaments/${t.id}`} className="name">
                      {t.nom}
                    </Link>
                    <span className="badge badge--soft">
                      {t.format === "poule" ? "Poule" : "Élimination"}
                    </span>
                  </div>
                  <div className="mini-meta">
                    {[periode, t.max_participants ? `${inscrits}/${t.max_participants} inscrits` : `${inscrits} inscrits`]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  {ratio !== null && (
                    <div className="progress">
                      <i style={{ width: `${ratio}%` }} />
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* Un classement transparent */}
          <section className="card card--soft transparent-card">
            <h2 className="section-title section-title--sm">Un classement transparent</h2>
            <p>
              Battre un adversaire plus fort que vous rapporte plus de points que battre plus
              faible — et inversement pour une défaite. Aucune formule cachée : tout le calcul est
              public et <Link href="/aide#classement-elo">expliqué en détail</Link>, exemple chiffré
              à l&apos;appui.
            </p>
            <p>
              Votre ELO de départ est déduit de votre classement fédéral si vous le déclarez, puis
              il n&apos;évolue plus que par vos résultats. Un score n&apos;est pris en compte
              qu&apos;une fois validé par les deux joueurs, et un match contesté est exclu du calcul.
            </p>
            <p>
              Tout le monde figure dans le même classement, sans catégories séparées : un vivier
              unique, c&apos;est un adversaire de votre niveau bien plus facile à trouver.{" "}
              <Link href="/aide#classement-mixte" className="transparent-card-cta">En savoir plus sur la mixité</Link>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
