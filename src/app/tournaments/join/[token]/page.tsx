import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { resolveInvitationToken } from "@/lib/tournaments";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";

async function rejoindreViaLien(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const tournamentId = String(formData.get("tournament_id"));
  const type = String(formData.get("type"));

  await supabase.from("tournament_participants").upsert({
    tournament_id: tournamentId,
    user_id: user.id,
    statut: type === "ouvert" ? "inscrit" : "invite",
  });

  redirect(`/tournaments/${tournamentId}`);
}

export default async function JoinTournamentPage({ params }: { params: { token: string } }) {
  const resolved = await resolveInvitationToken(params.token);
  if (!resolved) {
    return (
      <div className="page page--narrow">
        <div className="page-head">
          <h1 className="page-title">Lien invalide</h1>
          <Link href="/" className="pill pill--outline pill--sm">
            ← Accueil
          </Link>
        </div>
        <p className="text-note">
          Ce lien d&apos;inscription n&apos;est plus valide. <Link href="/tournaments">Voir les tournois</Link>
        </p>
      </div>
    );
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("id, nom, type, format, organisateur_id")
    .eq("id", resolved.tournamentId)
    .single();

  if (!tournoi) redirect("/tournaments");

  const profils = await getPublicProfiles([tournoi.organisateur_id]);

  if (user) {
    const { data: participation } = await supabase
      .from("tournament_participants")
      .select("statut")
      .eq("tournament_id", tournoi.id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (participation && participation.statut !== "retire") {
      redirect(`/tournaments/${tournoi.id}`);
    }
  }

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Invitation à un tournoi</h1>
        <Link href="/" className="pill pill--outline pill--sm">
          ← Accueil
        </Link>
      </div>
      <div className="card wizard-card">
        <div className="tournament-name">{tournoi.nom}</div>
        <p className="text-note">
          Organisé par {nomAffiche(profils.get(tournoi.organisateur_id))} ·{" "}
          {tournoi.format === "poule" ? "Poule" : "Élimination directe"}
        </p>
        {user ? (
          <form action={rejoindreViaLien} style={{ marginTop: 16 }}>
            <input type="hidden" name="tournament_id" value={tournoi.id} />
            <input type="hidden" name="type" value={tournoi.type} />
            <button className="cta cta--primary" type="submit">
              Rejoindre le tournoi
            </button>
          </form>
        ) : (
          <Link
            href={`/login?next=${encodeURIComponent(`/tournaments/join/${params.token}`)}`}
            className="cta cta--primary"
            style={{ marginTop: 16 }}
          >
            Se connecter pour rejoindre
          </Link>
        )}
      </div>
    </div>
  );
}
