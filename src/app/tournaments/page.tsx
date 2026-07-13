import { createClient } from "@/lib/supabase/server";

export default async function TournamentsPage() {
  const supabase = createClient();

  const { data: tournois } = await supabase
    .from("tournaments")
    .select("*, organisateur:organisateur_id(pseudo)")
    .eq("sport", "tennis")
    .order("created_at", { ascending: false });

  return (
    <div>
      <h1>Tournois</h1>
      <a className="btn-primary" href="/tournaments/new">
        Créer un tournoi
      </a>

      <ul>
        {tournois?.map((t: any) => (
          <li key={t.id}>
            <a href={`/tournaments/${t.id}`}>{t.nom}</a> — organisé par {t.organisateur?.pseudo} —{" "}
            {t.type} — format {t.format}
          </li>
        ))}
      </ul>
    </div>
  );
}
