import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge, getChallengeSlotsInfo } from "@/lib/challenges";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { ChallengeOpponentForm } from "@/components/challenge-opponent-form";

async function envoyerDefi(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const opponentId = String(formData.get("opponent_id"));
  try {
    await createChallenge({ challengerId: user.id, opponentId, sport: "tennis" });
  } catch (error) {
    // Erreur métier attendue (ex. limite de défis en attente atteinte) :
    // affichée sur la page plutôt que de laisser planter le rendu du Server
    // Action, cf. redirect ci-dessous.
    const message = error instanceof Error ? error.message : "Impossible d'envoyer le défi.";
    redirect(`/challenges/new?erreur=${encodeURIComponent(message)}`);
  }
  redirect("/challenges");
}

export default async function NewChallengePage({
  searchParams,
}: {
  searchParams: { erreur?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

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

  // Lecture publique du pseudo/nom via get_public_profiles : une jointure
  // imbriquée classique sur public.users renvoie null pour quiconque n'est
  // pas soi-même (RLS self-only), cf. supabase/schema.sql.
  const profils = await getPublicProfiles((joueursData ?? []).map((j) => j.user_id));
  const joueurs = (joueursData ?? []).map((j: any) => ({
    userId: j.user_id,
    nom: nomAffiche(profils.get(j.user_id)),
    pseudo: profils.get(j.user_id)?.pseudo ?? "",
    elo: Number(j.elo_rating),
    classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
  }));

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
        ) : joueurs.length === 0 ? (
          <p className="text-note">Aucun autre joueur disponible.</p>
        ) : (
          <ChallengeOpponentForm joueurs={joueurs} envoyerDefi={envoyerDefi} />
        )}
      </div>
    </div>
  );
}
