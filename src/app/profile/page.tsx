import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { ChangePasswordForm } from "@/components/change-password-form";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { deleteAccount } from "@/lib/account";
import { normaliserPseudoFacebook } from "@/lib/format";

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

async function modifierIdentite(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const prenom = String(formData.get("prenom") ?? "").trim() || null;
  const nom = String(formData.get("nom") ?? "").trim() || null;

  await supabase.from("users").update({ prenom, nom }).eq("id", user.id);
}

async function modifierCoordonnees(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const telephone = String(formData.get("telephone") ?? "").trim() || null;
  // WhatsApp n'est plus un champ libre : la quasi-totalité des numéros
  // WhatsApp personnels sont le même numéro que le téléphone, donc on ne le
  // redemande pas séparément — une case à cocher suffit (cf. LinkedIn,
  // fiches Google Business...). whatsapp reste dérivé de telephone, jamais
  // une valeur distincte saisie par l'utilisateur.
  const whatsappMemeNumero = formData.get("whatsapp_meme_numero") === "on";
  const whatsapp = whatsappMemeNumero ? telephone : null;
  const facebook = normaliserPseudoFacebook(String(formData.get("facebook") ?? ""));
  let contactPrefere = String(formData.get("contact_prefere") ?? "").trim() || null;

  // Garde-fou de cohérence : le moyen préféré doit pointer vers un champ
  // effectivement renseigné (l'email de contact = l'email de connexion,
  // toujours renseigné).
  const valeurs: Record<string, string | null> = { email: user.email ?? null, telephone, whatsapp, facebook };
  if (contactPrefere && !valeurs[contactPrefere]) contactPrefere = null;

  await supabase
    .from("users")
    .update({ telephone, whatsapp, facebook, contact_prefere: contactPrefere })
    .eq("id", user.id);
}

async function declarerClassementFederal(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const classementFederal = String(formData.get("classement_federal") ?? "");
  const numeroLicence = String(formData.get("numero_licence") ?? "").trim() || null;

  await supabase
    .from("users")
    .update({ classement_federal: classementFederal, numero_licence: numeroLicence })
    .eq("id", user.id);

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

async function supprimerMonCompte() {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  try {
    await deleteAccount(user.id);
  } catch (error) {
    // Erreur métier attendue (ex. tournoi non terminé) : affichée sur la
    // page plutôt que de laisser planter le rendu du Server Action, même
    // pattern que envoyerDefi (src/app/challenges/new/page.tsx).
    const message = error instanceof Error ? error.message : "Impossible de supprimer le compte.";
    redirect(`/profile?erreur=${encodeURIComponent(message)}`);
  }

  await supabase.auth.signOut();
  redirect("/compte-supprime");
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: { erreur?: string };
}) {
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

      {searchParams.erreur && (
        <div className="card">
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}

      <h2>Pseudo</h2>
      <form action={modifierPseudo} style={{ display: "flex", gap: "0.5rem" }}>
        <input type="text" name="pseudo" defaultValue={profil?.pseudo ?? ""} required />
        <button className="btn-primary" type="submit">
          Enregistrer
        </button>
      </form>

      <h2>Identité</h2>
      <form action={modifierIdentite} style={{ display: "flex", gap: "0.5rem" }}>
        <input type="text" name="prenom" placeholder="Prénom" defaultValue={profil?.prenom ?? ""} />
        <input type="text" name="nom" placeholder="Nom" defaultValue={profil?.nom ?? ""} />
        <button className="btn-primary" type="submit">
          Enregistrer
        </button>
      </form>

      <h2>Coordonnées de contact</h2>
      <p>
        Téléphone, WhatsApp et Facebook sont facultatifs — ils permettent à vos partenaires de jeu
        de vous contacter. Choisissez le moyen que vous préférez qu&apos;on utilise ; il sera
        visible par les autres joueurs connectés.
      </p>
      <form action={modifierCoordonnees} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <label>
          Email
          <br />
          <input type="email" value={user.email ?? ""} disabled />
          <br />
          <span className="text-note">
            Cet email est aussi votre email de connexion — pour le changer, changez votre email de
            connexion.
          </span>
        </label>
        <label>
          Téléphone
          <br />
          <input type="tel" name="telephone" defaultValue={profil?.telephone ?? ""} />
        </label>
        <label>
          <input type="checkbox" name="whatsapp_meme_numero" defaultChecked={!!profil?.whatsapp} />{" "}
          Ce numéro est aussi disponible sur WhatsApp
        </label>
        <label>
          Pseudo Facebook
          <br />
          <input type="text" name="facebook" placeholder="ex: arnaud.duhamel" defaultValue={profil?.facebook ?? ""} />
        </label>

        <fieldset>
          <legend>Moyen de contact préféré</legend>
          <label>
            <input type="radio" name="contact_prefere" value="email" defaultChecked={profil?.contact_prefere === "email"} />{" "}
            Email
          </label>
          <br />
          <label>
            <input
              type="radio"
              name="contact_prefere"
              value="telephone"
              defaultChecked={profil?.contact_prefere === "telephone"}
            />{" "}
            Téléphone
          </label>
          <br />
          <label>
            <input
              type="radio"
              name="contact_prefere"
              value="whatsapp"
              defaultChecked={profil?.contact_prefere === "whatsapp"}
            />{" "}
            WhatsApp
          </label>
          <br />
          <label>
            <input
              type="radio"
              name="contact_prefere"
              value="facebook"
              defaultChecked={profil?.contact_prefere === "facebook"}
            />{" "}
            Facebook / Messenger
          </label>
        </fieldset>

        <button className="btn-primary" type="submit" style={{ alignSelf: "flex-start" }}>
          Enregistrer
        </button>
      </form>

      <h2>Mot de passe</h2>
      <p>
        Définissez ou changez le mot de passe de votre compte — utile aussi si vous vous êtes
        inscrit(e) via Google/Facebook/X et souhaitez pouvoir vous connecter avec un mot de passe.
      </p>
      <ChangePasswordForm />

      <h2>Licence fédérale (tennis)</h2>
      <p>
        Ces informations servent uniquement à calculer votre ELO de départ. Une fois le profil
        sportif créé, seul le résultat de vos matchs fait évoluer votre ELO. Le numéro de licence
        n&apos;est jamais visible par les autres joueurs.
      </p>
      <form
        action={declarerClassementFederal}
        style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}
      >
        <input
          type="text"
          name="classement_federal"
          placeholder="Classement fédéral, ex: 15/1, NC, 30/2..."
          defaultValue={profil?.classement_federal ?? ""}
        />
        <input
          type="text"
          name="numero_licence"
          placeholder="Numéro de licence FFT"
          defaultValue={profil?.numero_licence ?? ""}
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

      <h2>Zone dangereuse</h2>
      <DeleteAccountButton action={supprimerMonCompte} />
    </div>
  );
}
