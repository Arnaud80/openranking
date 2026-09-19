"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/password";
import { normaliserPseudoFacebook, optionsClassementFederal } from "@/lib/format";
import { cheminApresConfirmationEmail } from "@/lib/safe-redirect";
import type { BaremeClassementFederal } from "@/lib/federal-ranking";

const OPTIONS_CONTACT_PREFERE: { valeur: string; libelle: string }[] = [
  { valeur: "email", libelle: "Email" },
  { valeur: "telephone", libelle: "Téléphone" },
  { valeur: "whatsapp", libelle: "WhatsApp" },
  { valeur: "facebook", libelle: "Facebook" },
];

const LIBELLES_CONTACT_PREFERE: Record<string, string> = {
  telephone: "Téléphone",
  whatsapp: "WhatsApp (cochez « Ce numéro est aussi disponible sur WhatsApp »)",
  facebook: "Facebook",
};

function traduireErreurSupabase(message: string): string {
  if (message.includes("already registered") || message.includes("already been registered")) {
    return "Cette adresse email est déjà utilisée.";
  }
  if (message.includes("Unable to validate email") || message.includes("invalid")) {
    return "Adresse email invalide.";
  }
  return `Erreur : ${message}`;
}

export function SignupForm({
  bareme,
  next = "/",
}: {
  bareme: BaremeClassementFederal[];
  /** Chemin interne post-confirmation (invitation, etc.), déjà validé côté serveur. */
  next?: string;
}) {
  const supabase = createClient();
  const options = optionsClassementFederal(bareme);
  const [pseudo, setPseudo] = useState("");
  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [sexe, setSexe] = useState<"F" | "M" | "">("");
  const [preferenceMixite, setPreferenceMixite] = useState<"peu_importe" | "non_mixte">("peu_importe");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [telephone, setTelephone] = useState("");
  const [whatsappMemeNumero, setWhatsappMemeNumero] = useState(false);
  const [facebook, setFacebook] = useState("");
  const [contactPrefere, setContactPrefere] = useState("");
  const [classementFederal, setClassementFederal] = useState("");
  const [numeroLicence, setNumeroLicence] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);

    const pseudoTrimmed = pseudo.trim();
    const formErrors: string[] = [];

    if (!pseudoTrimmed) {
      formErrors.push("Le pseudo est obligatoire.");
    }
    if (!sexe) {
      formErrors.push("Le genre est obligatoire.");
    }
    const passwordCheck = validatePassword(password);
    formErrors.push(...passwordCheck.errors);
    if (password !== confirmPassword) {
      formErrors.push("Les deux mots de passe ne correspondent pas.");
    }

    // Même garde-fou de cohérence que modifierCoordonnees côté /profile : le
    // moyen de contact préféré doit pointer vers un champ effectivement
    // renseigné, sinon on refuse plutôt que de le faire disparaître
    // silencieusement.
    const telephoneTrim = telephone.trim();
    const facebookNormalise = normaliserPseudoFacebook(facebook);
    const whatsapp = whatsappMemeNumero ? telephoneTrim : "";
    const valeursContact: Record<string, string> = {
      email,
      telephone: telephoneTrim,
      whatsapp,
      facebook: facebookNormalise ?? "",
    };
    if (contactPrefere && !valeursContact[contactPrefere]) {
      formErrors.push(
        `Moyen de contact préféré non valide : le champ « ${LIBELLES_CONTACT_PREFERE[contactPrefere] ?? contactPrefere} » est vide.`
      );
    }

    if (formErrors.length > 0) {
      setErrors(formErrors);
      return;
    }

    setLoading(true);
    try {
      const { data: disponible, error: rpcError } = await supabase.rpc("pseudo_disponible", {
        p_pseudo: pseudoTrimmed,
      });
      if (rpcError) {
        setErrors([traduireErreurSupabase(rpcError.message)]);
        return;
      }
      if (!disponible) {
        setErrors(["Ce pseudo est déjà utilisé."]);
        return;
      }

      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            user_name: pseudoTrimmed,
            prenom: prenom.trim(),
            nom: nom.trim(),
            sexe,
            preference_mixite: preferenceMixite,
            telephone: telephoneTrim,
            whatsapp_meme_numero: whatsappMemeNumero,
            facebook: facebookNormalise ?? "",
            contact_prefere: contactPrefere,
            classement_federal: classementFederal,
            numero_licence: numeroLicence.trim(),
          },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(cheminApresConfirmationEmail(next))}`,
        },
      });

      if (signUpError) {
        setErrors([traduireErreurSupabase(signUpError.message)]);
        return;
      }

      setSuccess(true);
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div>
        <h1>Vérifiez votre boîte mail</h1>
        <p>
          Un email de confirmation a été envoyé à <strong>{email}</strong>. Cliquez sur le lien
          qu&apos;il contient pour activer votre compte
          {next && next !== "/" ? (
            " : vous serez ensuite renvoyé vers l'invitation."
          ) : (
            <>
              , puis <Link href="/login">connectez-vous</Link>.
            </>
          )}
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1>Créer un compte</h1>
      <p>Inscrivez-vous avec votre pseudo, votre email et un mot de passe.</p>
      <form
        onSubmit={handleSubmit}
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 420 }}
      >
        <h2 className="section-title section-title--sm">Identité</h2>

        <label htmlFor="pseudo">Pseudo</label>
        <input
          id="pseudo"
          type="text"
          value={pseudo}
          onChange={(e) => setPseudo(e.target.value)}
          required
        />

        <div className="field-row">
          <label className="field">
            <span>Prénom (facultatif)</span>
            <input type="text" value={prenom} onChange={(e) => setPrenom(e.target.value)} />
          </label>
          <label className="field">
            <span>Nom (facultatif)</span>
            <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} />
          </label>
        </div>

        <div className="field">
          <span>Genre</span>
          <div className="pill-toggle">
            <button
              type="button"
              className={`pill pill--sm ${sexe === "F" ? "pill--primary" : "pill--outline"}`}
              onClick={() => setSexe("F")}
            >
              Féminin
            </button>
            <button
              type="button"
              className={`pill pill--sm ${sexe === "M" ? "pill--primary" : "pill--outline"}`}
              onClick={() => setSexe("M")}
            >
              Masculin
            </button>
          </div>
          <p style={{ color: "var(--text-3)", fontSize: "0.85rem" }}>
            Cette information est utilisée uniquement pour indiquer à vos partenaires s&apos;il
            s&apos;agit d&apos;une rencontre mixte ou non.
          </p>
        </div>

        <div className="field">
          <span>Je souhaite participer à des rencontres :</span>
          <div className="pill-toggle">
            <button
              type="button"
              className={`pill pill--sm ${preferenceMixite === "peu_importe" ? "pill--primary" : "pill--outline"}`}
              onClick={() => setPreferenceMixite("peu_importe")}
            >
              Mixtes ou non-mixtes (peu importe)
            </button>
            <button
              type="button"
              className={`pill pill--sm ${preferenceMixite === "non_mixte" ? "pill--primary" : "pill--outline"}`}
              onClick={() => setPreferenceMixite("non_mixte")}
            >
              Uniquement non-mixtes
            </button>
          </div>
        </div>

        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <label htmlFor="password">Mot de passe</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <label htmlFor="confirmPassword">Confirmer le mot de passe</label>
        <input
          id="confirmPassword"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />

        <p style={{ color: "var(--text-3)", fontSize: "0.85rem" }}>
          Le mot de passe doit contenir au moins 12 caractères, une majuscule, une minuscule, un
          chiffre et un caractère spécial.
        </p>

        <h2 className="section-title section-title--sm" style={{ marginTop: "0.5rem" }}>
          Coordonnées de contact
        </h2>
        <p style={{ color: "var(--text-3)", fontSize: "0.85rem", marginTop: "-0.4rem" }}>
          Facultatif — permettent à vos partenaires de jeu de vous contacter. Tout est modifiable
          plus tard depuis « Mon profil ».
        </p>

        <label className="field">
          <span>Téléphone</span>
          <input type="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} />
        </label>
        <label className="field-checkbox">
          <input
            type="checkbox"
            checked={whatsappMemeNumero}
            onChange={(e) => setWhatsappMemeNumero(e.target.checked)}
          />
          Ce numéro est aussi disponible sur WhatsApp
        </label>
        <label className="field">
          <span>Pseudo Facebook</span>
          <input
            type="text"
            placeholder="ex: arnaud.duhamel"
            value={facebook}
            onChange={(e) => setFacebook(e.target.value)}
          />
        </label>

        <div className="field">
          <span>Moyen de contact préféré (facultatif)</span>
          <div className="pill-toggle">
            {OPTIONS_CONTACT_PREFERE.map(({ valeur, libelle }) => (
              <button
                key={valeur}
                type="button"
                className={`pill pill--sm ${contactPrefere === valeur ? "pill--primary" : "pill--outline"}`}
                onClick={() => setContactPrefere(contactPrefere === valeur ? "" : valeur)}
              >
                {libelle}
              </button>
            ))}
          </div>
        </div>

        <h2 className="section-title section-title--sm" style={{ marginTop: "0.5rem" }}>
          Licence fédérale (tennis)
        </h2>

        <label htmlFor="classementFederal">Classement fédéral (facultatif)</label>
        <select
          id="classementFederal"
          value={classementFederal}
          onChange={(e) => setClassementFederal(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <p style={{ color: "var(--text-3)", fontSize: "0.85rem", marginTop: "-0.4rem" }}>
          {next.startsWith("/i/")
            ? "Sert de cote de départ pour le match que vous allez valider (sinon 1100). Modifiable plus tard depuis « Mon profil » tant que vous n'avez pas encore joué de match."
            : "Sert uniquement à calculer votre ELO de départ — modifiable plus tard depuis « Mon profil » tant que vous n'avez pas encore joué de match."}
        </p>

        <label className="field">
          <span>Numéro de licence (facultatif)</span>
          <input
            type="text"
            placeholder="Numéro de licence FFT"
            value={numeroLicence}
            onChange={(e) => setNumeroLicence(e.target.value)}
          />
        </label>
        <p style={{ color: "var(--text-3)", fontSize: "0.85rem", marginTop: "-0.4rem" }}>
          Jamais visible par les autres joueurs.
        </p>

        {errors.length > 0 && (
          <ul style={{ color: "var(--down)", margin: 0, paddingLeft: "1.2rem" }}>
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}

        <button className="btn-primary" type="submit" disabled={loading}>
          {loading ? "Création en cours…" : "Créer mon compte"}
        </button>
      </form>
      <p style={{ marginTop: "1rem" }}>
        Déjà un compte ?{" "}
        <Link href={next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login"}>
          Se connecter
        </Link>
      </p>
    </div>
  );
}
