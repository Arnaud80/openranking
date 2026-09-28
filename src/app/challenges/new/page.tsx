import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge, getChallengeSlotsInfo } from "@/lib/challenges";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { avecDistances } from "@/lib/distances";
import { ChallengeOpponentForm } from "@/components/challenge-opponent-form";

async function envoyerDefi(formData: FormData) {
  "use server";
  const supabase = createClient();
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

export default async function NewChallengePage({
  searchParams,
}: {
  searchParams: { erreur?: string };
}) {
  const supabase = createClient();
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
  const { data: joueursData } = limiteAtteinte
    ? ({ data: [] } as { data: { user_id: string; elo_rating: number }[] })
    : await supabase
        .from("sport_profiles")
        .select("user_id, elo_rating")
        .eq("sport", "tennis")
        .neq("user_id", user.id)
        .order("elo_rating", { ascending: false })
        .limit(30);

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
  const profils = await getPublicProfiles([...(joueursData ?? []).map((j) => j.user_id), user.id]);
  const moiCompat = { sexe: profils.get(user.id)?.sexe ?? null, preferenceMixite: profils.get(user.id)?.preference_mixite ?? "peu_importe" };
  const joueurs = await avecDistances((joueursData ?? [])
    .filter(
      (j) =>
        !adversairesDejaEngages.has(j.user_id) &&
        !profils.get(j.user_id)?.is_deleted &&
        verifierCompatibiliteDefi(moiCompat, {
          sexe: profils.get(j.user_id)?.sexe ?? null,
          preferenceMixite: profils.get(j.user_id)?.preference_mixite ?? "peu_importe",
        }) === null
    )
    .map((j: any) => ({
      userId: j.user_id,
      nom: nomAffiche(profils.get(j.user_id)),
      pseudo: profils.get(j.user_id)?.pseudo ?? "",
      elo: Number(j.elo_rating),
      classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
      sexe: profils.get(j.user_id)?.sexe ?? null,
      avatarUrl: profils.get(j.user_id)?.avatar_url ?? null,
    })));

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
        {limiteAtteinte ? (
          <p className="text-note">
            Vous avez déjà {maxDefis} défis en attente. Attendez une réponse (ou annulez-en un
            depuis la page Défis) avant d&apos;en envoyer un nouveau.
          </p>
        ) : (
          <ChallengeOpponentForm joueurs={joueurs} envoyerDefi={envoyerDefi} />
        )}
      </div>
    </div>
  );
}
