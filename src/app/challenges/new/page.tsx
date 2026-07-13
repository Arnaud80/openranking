import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { createChallenge } from "@/lib/challenges";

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
  const { data: joueurs } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating, users(pseudo)")
    .eq("sport", "tennis")
    .neq("user_id", user.id)
    .order("elo_rating", { ascending: false })
    .limit(30);

  return (
    <div>
      <h1>Lancer un défi</h1>
      <form action={envoyerDefi}>
        <label htmlFor="opponent_id">Choisir un adversaire (classé par ELO) :</label>
        <select name="opponent_id" id="opponent_id" required>
          {joueurs?.map((j: any) => (
            <option key={j.user_id} value={j.user_id}>
              {j.users?.pseudo} — ELO {j.elo_rating}
            </option>
          ))}
        </select>
        <button className="btn-primary" type="submit" style={{ marginLeft: "0.75rem" }}>
          Envoyer le défi
        </button>
      </form>
    </div>
  );
}
