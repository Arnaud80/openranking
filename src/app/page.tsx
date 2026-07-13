import { createClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const supabase = createClient();

  const { data: classement } = await supabase
    .from("sport_profiles")
    .select("elo_rating, elo_k_factor, nb_matchs_joues, users(pseudo)")
    .eq("sport", "tennis")
    .order("elo_rating", { ascending: false })
    .limit(50);

  return (
    <div>
      <h1>Classement public — Tennis</h1>
      <p>
        Le classement est calculé selon la méthode ELO. Le K-factor utilisé est{" "}
        <strong>public et transparent</strong> : 32 pour les joueurs ayant moins de 20 matchs
        joués, 16 au-delà. Voir <a href="/comment-ca-marche">comment fonctionne le classement</a>.
      </p>

      <table className="ranking">
        <thead>
          <tr>
            <th>#</th>
            <th>Joueur</th>
            <th>ELO</th>
            <th>K-factor</th>
            <th>Matchs joués</th>
          </tr>
        </thead>
        <tbody>
          {classement?.map((row: any, index: number) => (
            <tr key={index}>
              <td>{index + 1}</td>
              <td>{row.users?.pseudo}</td>
              <td>{row.elo_rating}</td>
              <td>{row.elo_k_factor}</td>
              <td>{row.nb_matchs_joues}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
