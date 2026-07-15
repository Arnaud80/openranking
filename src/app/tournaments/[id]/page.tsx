import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { awardTrophies } from "@/lib/trophies";

async function sinscrire(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const tournamentId = String(formData.get("tournament_id"));
  await supabase.from("tournament_participants").upsert({
    tournament_id: tournamentId,
    user_id: user.id,
  });
  await awardTrophies(user.id);
}

export default async function TournamentDetailPage({ params }: { params: { id: string } }) {
  const supabase = createClient();

  const { data: tournoi } = await supabase
    .from("tournaments")
    .select("*, organisateur:organisateur_id(pseudo)")
    .eq("id", params.id)
    .single();

  if (!tournoi) redirect("/tournaments");

  const { data: participants } = await supabase
    .from("tournament_participants")
    .select("*, users(pseudo)")
    .eq("tournament_id", params.id);

  const { data: matchs } = await supabase
    .from("matches")
    .select("*, joueur1:joueur1_id(pseudo), joueur2:joueur2_id(pseudo)")
    .eq("tournament_id", params.id);

  return (
    <div>
      <h1>{tournoi.nom}</h1>
      <p>
        Organisé par {tournoi.organisateur?.pseudo} — {tournoi.type} — format {tournoi.format}
      </p>
      <p>
        Du {tournoi.date_debut ?? "?"} au {tournoi.date_fin ?? "?"}
        {tournoi.max_participants ? ` — max ${tournoi.max_participants} joueurs` : ""}
      </p>

      {tournoi.inscriptions_ouvertes && (
        <form action={sinscrire}>
          <input type="hidden" name="tournament_id" value={tournoi.id} />
          <button className="btn-primary" type="submit">
            S&apos;inscrire
          </button>
        </form>
      )}

      <h2>Joueurs inscrits ({participants?.length ?? 0})</h2>
      <ul>{participants?.map((p: any) => <li key={p.user_id}>{p.users?.pseudo}</li>)}</ul>

      <h2>Rencontres</h2>
      <ul>
        {matchs?.map((m: any) => (
          <li key={m.id}>
            {m.joueur1?.pseudo} vs {m.joueur2?.pseudo} — {m.score_propose ?? "à jouer"} (
            {m.statut})
          </li>
        ))}
      </ul>
    </div>
  );
}
