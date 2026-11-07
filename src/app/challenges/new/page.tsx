import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge, getChallengeSlotsInfo } from "@/lib/challenges";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { MESSAGE_PROFIL_INCOMPLET, raisonProfilIncomplet } from "@/lib/profil-complet";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { avecDistances } from "@/lib/distances";
import { getProximite, type LigneClassement } from "@/lib/classement";
import { ChallengeOpponentForm } from "@/components/challenge-opponent-form";
import type { SearchableJoueur } from "@/components/player-search-picker";

async function envoyerDefi(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const opponentId = String(formData.get("opponent_id") ?? "");
  const inviteEmail = String(formData.get("invite_email") ?? "");
  const canal = String(formData.get("canal") ?? "");
  const message = String(formData.get("message") ?? "");
  try {
    await createChallenge({
      challengerId: user.id,
      opponentId: opponentId || null,
      invitedEmail: inviteEmail || null,
      asLink: canal === "lien",
      sport: "tennis",
      message,
    });
  } catch (error) {
    // Erreur métier attendue (ex. limite de défis en attente atteinte) :
    // affichée sur la page plutôt que de laisser planter le rendu du Server
    // Action, cf. redirect ci-dessous.
    const libelle = error instanceof Error ? error.message : "Impossible d'envoyer le défi.";
    redirect(`/challenges/new?erreur=${encodeURIComponent(libelle)}`);
  }
  redirect("/challenges");
}

export const metadata = { robots: { index: false, follow: false } };

export default async function NewChallengePage(props: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=%2Fchallenges%2Fnew");

  // Vérifié en amont pour ne pas afficher le formulaire quand la limite est
  // déjà atteinte (cf. getChallengeSlotsInfo) — createChallenge revérifie
  // quand même la règle au moment de l'envoi, en garde-fou contre une
  // soumission concurrente (deux onglets, retry réseau).
  const { max: maxDefis, count: defisEnAttente } = await getChallengeSlotsInfo(user.id);
  const limiteAtteinte = defisEnAttente >= maxDefis;

  // Suggestions : joueurs de niveau ELO proche (classement public déjà accessible sur la home).
  // Pas besoin d'interroger la liste si la limite est déjà atteinte, le
  // formulaire ne sera de toute façon pas affiché.
  const [joueursQuery, proximite] = limiteAtteinte
    ? ([
        { data: [] as { user_id: string; elo_rating: number }[] },
        { ok: true as const, lignes: [] as LigneClassement[], hasHistory: false },
      ] as const)
    : await Promise.all([
        supabase
          .from("sport_profiles")
          .select("user_id, elo_rating")
          .eq("sport", "tennis")
          .neq("user_id", user.id)
          .order("elo_rating", { ascending: false })
          .limit(30),
        getProximite(100),
      ]);
  const joueursData = joueursQuery.data;

  // Pas plus d'un défi/match actif à la fois avec la même personne (cf.
  // createChallenge, qui bloque quand même l'envoi côté serveur) : on
  // retire ces adversaires-là de la liste plutôt que de laisser l'utilisateur
  // tomber sur l'erreur après coup.
  const [{ data: defisEnCours }, { data: matchsActifs }] = limiteAtteinte
    ? [{ data: [] as { challenger_id: string; opponent_id: string }[] }, { data: [] as { joueur1_id: string; joueur2_id: string }[] }]
    : await Promise.all([
        supabase
          .from("challenges")
          .select("challenger_id, opponent_id")
          .eq("statut", "pending")
          .or(`challenger_id.eq.${user.id},opponent_id.eq.${user.id}`),
        supabase
          .from("matches")
          .select("joueur1_id, joueur2_id")
          .is("tournament_id", null)
          .in("statut", ["en_attente", "contre_proposition", "litige"])
          .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`),
      ]);
  const adversairesDejaEngages = new Set([
    ...(defisEnCours ?? [])
      .map((c) => (c.challenger_id === user.id ? c.opponent_id : c.challenger_id))
      .filter((id): id is string => Boolean(id)),
    ...(matchsActifs ?? []).map((m) => (m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id)),
  ]);

  // Lecture publique du pseudo/nom via get_public_profiles : une jointure
  // imbriquée classique sur public.users renvoie null pour quiconque n'est
  // pas soi-même (RLS self-only), cf. supabase/schema.sql. On y inclut aussi
  // son propre profil pour évaluer la compatibilité de mixité ci-dessous.
  const lignesProches = proximite.ok ? proximite.lignes : [];
  const profils = await getPublicProfiles([
    ...(joueursData ?? []).map((j) => j.user_id),
    ...lignesProches.map((l) => l.userId),
    user.id,
  ]);
  const moiId = user.id;
  const moiCompat = { sexe: profils.get(moiId)?.sexe ?? null, preferenceMixite: profils.get(moiId)?.preference_mixite ?? "peu_importe" };
  function joueurAdmissible(userId: string) {
    if (userId === moiId) return false;
    const profil = profils.get(userId);
    if (!profil || profil.is_deleted || adversairesDejaEngages.has(userId)) return false;
    return (
      verifierCompatibiliteDefi(moiCompat, {
        sexe: profil.sexe,
        preferenceMixite: profil.preference_mixite,
      }) === null
    );
  }
  const versJoueur = (
    userId: string,
    elo: number,
    distanceKm: number | null
  ): SearchableJoueur => ({
    userId,
    nom: nomAffiche(profils.get(userId)),
    elo,
    classementFederal: profils.get(userId)?.classement_federal ?? null,
    sexe: profils.get(userId)?.sexe ?? null,
    avatarUrl: profils.get(userId)?.avatar_url ?? null,
    distanceKm,
  });
  const joueurs = await avecDistances(
    (joueursData ?? []).filter((j) => joueurAdmissible(j.user_id)).map((j) => versJoueur(j.user_id, Number(j.elo_rating), null))
  );
  const lignesProximite = lignesProches
    .filter((l) => joueurAdmissible(l.userId))
    .map((l, i) => ({ ...l, rang: i + 1 }));
  const proches = lignesProximite.map((l) => versJoueur(l.userId, l.elo, l.distanceKm));

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Lancer un défi</h1>
        <Link href="/challenges" className="pill pill--outline pill--sm">
          ← Défis
        </Link>
      </div>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <div className="card wizard-card">
        {raisonProfilIncomplet(profils.get(user.id)) ? (
          <p className="text-note">
            {MESSAGE_PROFIL_INCOMPLET}{" "}
            <Link href="/profile?next=%2Fchallenges%2Fnew">Compléter mon profil</Link>
          </p>
        ) : limiteAtteinte ? (
          <p className="text-note">
            Vous avez déjà {maxDefis} défis en attente. Attendez une réponse (ou annulez-en un
            depuis la page Défis) avant d&apos;en envoyer un nouveau.
          </p>
        ) : (
          <ChallengeOpponentForm
            joueurs={joueurs}
            proches={proches}
            lignesProximite={lignesProximite}
            ancreManquante={!proximite.ok && proximite.ancreManquante}
            distanceIndisponible={!proximite.ok && !proximite.ancreManquante}
            envoyerDefi={envoyerDefi}
          />
        )}
      </div>
    </div>
  );
}
