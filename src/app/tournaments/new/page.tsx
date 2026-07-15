import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { awardTrophies } from "@/lib/trophies";

async function creerTournoi(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const nom = String(formData.get("nom"));
  const dateDebut = String(formData.get("date_debut") || "");
  const dateFin = String(formData.get("date_fin") || "");
  const maxParticipants = Number(formData.get("max_participants") || 0) || null;
  const type = String(formData.get("type") || "prive");

  const { data: tournoi, error } = await supabase
    .from("tournaments")
    .insert({
      nom,
      organisateur_id: user.id,
      sport: "tennis",
      type,
      format: "poule", // seul le mode poule est disponible au MVP
      date_debut: dateDebut || null,
      date_fin: dateFin || null,
      max_participants: maxParticipants,
    })
    .select()
    .single();

  if (error) throw error;
  await awardTrophies(user.id);
  redirect(`/tournaments/${tournoi.id}`);
}

export default async function NewTournamentPage() {
  return (
    <div>
      <h1>Créer un tournoi</h1>
      <p>
        Le MVP ne propose que le mode <strong>poule</strong> (rencontres tous contre tous). Le
        mode élimination directe arrive en V2.
      </p>
      <form action={creerTournoi} style={{ display: "flex", flexDirection: "column", gap: "0.6rem", maxWidth: 400 }}>
        <label>
          Nom du tournoi
          <input type="text" name="nom" required />
        </label>
        <label>
          Type
          <select name="type">
            <option value="prive">Privé (sur invitation)</option>
            <option value="ouvert">Ouvert</option>
          </select>
        </label>
        <label>
          Date de début
          <input type="date" name="date_debut" />
        </label>
        <label>
          Date de fin
          <input type="date" name="date_fin" />
        </label>
        <label>
          Nombre maximum d&apos;inscrits
          <input type="number" name="max_participants" min={2} />
        </label>
        <button className="btn-primary" type="submit">
          Créer
        </button>
      </form>
    </div>
  );
}
