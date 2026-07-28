import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { ChangePasswordForm } from "@/components/change-password-form";

async function modifierPseudo(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const pseudo = String(formData.get("pseudo") ?? "").trim();
  if (!pseudo) return;

  await supabase.from("users").update({ pseudo }).eq("id", user.id);
}

async function declarerClassementFederal(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const classementFederal = String(formData.get("classement_federal") ?? "");

  await supabase.from("users").update({ classement_federal: classementFederal }).eq("id", user.id);

  const { data: mapping } = await supabase
    .from("federal_ranking_elo_mapping")
    .select("elo_initial")
    .eq("classement_federal", classementFederal)
    .single();

  const eloInitial = mapping?.elo_initial ?? 1200;

  await supabase
    .from("sport_profiles")
    .upsert(
      { user_id: user.id, sport: "tennis", elo_rating: eloInitial },
      { onConflict: "user_id,sport", ignoreDuplicates: true }
    );
}

export default async function ProfilePage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=%2Fprofile");

  const { data: profil } = await supabase.from("users").select("*").eq("id", user.id).single();
  const { data: sportProfile } = await supabase
    .from("sport_profiles")
    .select("*")
    .eq("user_id", user.id)
    .eq("sport", "tennis")
    .single();

  const { data: trophees } = await supabase
    .from("user_trophies")
    .select("obtenu_le, trophies(categorie, seuil, libelle)")
    .eq("user_id", user.id)
    .order("obtenu_le", { ascending: false });

  return (
    <div>
      <h1>Mon profil</h1>
      <p>ELO tennis actuel : {sportProfile?.elo_rating ?? "non initialisé"}</p>

      <h2>Pseudo</h2>
      <form action={modifierPseudo} style={{ display: "flex", gap: "0.5rem" }}>
        <input type="text" name="pseudo" defaultValue={profil?.pseudo ?? ""} required />
        <button className="btn-primary" type="submit">
          Enregistrer
        </button>
      </form>

      <h2>Mot de passe</h2>
      <p>
        Définissez ou changez le mot de passe de votre compte — utile aussi si vous vous êtes
        inscrit(e) via Google/Facebook/X et souhaitez pouvoir vous connecter avec un mot de passe.
      </p>
      <ChangePasswordForm />

      <h2>Déclarer mon classement fédéral (tennis)</h2>
      <p>
        Cette information sert uniquement à calculer votre ELO de départ. Une fois le profil
        sportif créé, seul le résultat de vos matchs fait évoluer votre ELO.
      </p>
      <form action={declarerClassementFederal} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          type="text"
          name="classement_federal"
          placeholder="ex: 15/1, NC, 30/2..."
          defaultValue={profil?.classement_federal ?? ""}
        />
        <button className="btn-primary" type="submit">
          Enregistrer
        </button>
      </form>

      <h2>Trophées</h2>
      {trophees && trophees.length > 0 ? (
        <ul className="trophy-list">
          {trophees.map((t: any, index: number) => (
            <li key={index}>
              🏆 {t.trophies?.libelle}
              <span className="trophy-date">
                {" "}
                — obtenu le {new Date(t.obtenu_le).toLocaleDateString("fr-FR")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Aucun trophée débloqué pour l&apos;instant. Relevez des défis, gagnez des matchs ou créez un tournoi !</p>
      )}
    </div>
  );
}
