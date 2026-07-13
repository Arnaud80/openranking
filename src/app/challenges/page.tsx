import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { acceptChallenge } from "@/lib/challenges";

async function accepter(formData: FormData) {
  "use server";
  const challengeId = String(formData.get("challenge_id"));
  await acceptChallenge(challengeId);
}

export default async function ChallengesPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: recus } = await supabase
    .from("challenges")
    .select("*, challenger:challenger_id(pseudo)")
    .eq("opponent_id", user.id)
    .eq("statut", "pending");

  const { data: envoyes } = await supabase
    .from("challenges")
    .select("*, opponent:opponent_id(pseudo)")
    .eq("challenger_id", user.id)
    .in("statut", ["pending", "accepted"]);

  return (
    <div>
      <h1>Mes défis</h1>
      <p>
        Vous pouvez avoir jusqu&apos;à 3 défis envoyés en attente simultanément. Le premier accepté
        annule automatiquement les deux autres. Un défi non traité est refusé après 72h.
      </p>

      <a className="btn-primary" href="/challenges/new">
        Lancer un défi
      </a>

      <h2>Défis reçus</h2>
      <ul>
        {recus?.map((c: any) => (
          <li key={c.id}>
            {c.challenger?.pseudo} vous défie — expire le{" "}
            {new Date(c.expires_at).toLocaleDateString("fr-FR")}
            <form action={accepter} style={{ display: "inline", marginLeft: "0.5rem" }}>
              <input type="hidden" name="challenge_id" value={c.id} />
              <button className="btn-primary" type="submit">
                Accepter
              </button>
            </form>
          </li>
        ))}
      </ul>

      <h2>Défis envoyés</h2>
      <ul>
        {envoyes?.map((c: any) => (
          <li key={c.id}>
            {c.opponent?.pseudo} — statut : {c.statut}
          </li>
        ))}
      </ul>
    </div>
  );
}
