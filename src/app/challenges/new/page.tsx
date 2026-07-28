import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge } from "@/lib/challenges";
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
  await createChallenge({ challengerId: user.id, opponentId, sport: "tennis" });
  redirect("/challenges");
}

export default async function NewChallengePage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Suggestions : joueurs de niveau ELO proche (classement public déjà accessible sur la home)
  const { data: joueursData } = await supabase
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
      <div className="card wizard-card">
        {joueurs.length === 0 ? (
          <p className="text-note">Aucun autre joueur disponible.</p>
        ) : (
          <ChallengeOpponentForm joueurs={joueurs} envoyerDefi={envoyerDefi} />
        )}
      </div>
    </div>
  );
}
