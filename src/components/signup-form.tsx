"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/password";
import { normaliserNomPersonne, optionsClassementFederal } from "@/lib/format";
import { cheminApresConfirmationEmail } from "@/lib/safe-redirect";
import { AuthOAuth } from "@/components/auth-oauth";
import { SeparateurAuth } from "@/components/derniere-methode-auth";
import { memoriserDerniereMethode } from "@/lib/methode-auth";
import { ChoixLieu } from "@/components/choix-lieu";
import { metadonneesLieu } from "@/lib/lieu-inscription";
import type { BaremeClassementFederal } from "@/lib/federal-ranking";
import type { CommuneTrouvee, SaisieLieu } from "@/lib/geocodage";
import type { ResultatSaisieLieu } from "@/lib/lieu-joueur";
import type { ResultatVilles } from "@/lib/communes-geo";
import type { ClubConnu } from "@/lib/geo";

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
  facebookArriveBientot,
  rechercherClubs,
  rechercherVilles,
  preparerLieu,
}: {
  bareme: BaremeClassementFederal[];
  /** Chemin interne post-confirmation (invitation, etc.), déjà validé côté serveur. */
  next?: string;
  facebookArriveBientot: boolean;
  rechercherClubs: (
    texte: string
  ) => Promise<{ ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string }>;
  rechercherVilles: (q: string) => Promise<ResultatVilles>;
  preparerLieu: (saisie: SaisieLieu) => Promise<ResultatSaisieLieu>;
}) {
  const supabase = createClient();
  const options = optionsClassementFederal(bareme);
  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [sexe, setSexe] = useState<"F" | "M" | "">("");
  const [preferenceMixite, setPreferenceMixite] = useState<"peu_importe" | "non_mixte">("peu_importe");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [classementFederal, setClassementFederal] = useState("");
  const [optinCommunaute, setOptinCommunaute] = useState(false);
  const [lieu, setLieu] = useState<SaisieLieu | null>(null);
  const [communes, setCommunes] = useState<CommuneTrouvee[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);

    const formErrors: string[] = [];
    const prenomNet = normaliserNomPersonne(prenom, "prénom");
    const nomNet = normaliserNomPersonne(nom, "nom");
    if (!prenomNet.ok) formErrors.push(prenomNet.erreur);
    if (!nomNet.ok) formErrors.push(nomNet.erreur);

    if (!sexe) {
      formErrors.push("Le genre est obligatoire.");
    }
    if (!lieu || lieu.ancre === null) {
      formErrors.push("Indiquez votre club ou votre ville.");
    }
    const passwordCheck = validatePassword(password);
    formErrors.push(...passwordCheck.errors);
    if (password !== confirmPassword) {
      formErrors.push("Les deux mots de passe ne correspondent pas.");
    }

    if (formErrors.length > 0) {
      setErrors(formErrors);
      return;
    }

    if (!prenomNet.ok || !nomNet.ok || !sexe || !lieu || lieu.ancre === null) return;

    setLoading(true);
    try {
      const prepare = await preparerLieu(lieu);
      if (!prepare.ok) {
        setCommunes(prepare.communes ?? []);
        setErrors([prepare.erreur]);
        return;
      }
      setCommunes([]);

      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            prenom: prenomNet.valeur,
            nom: nomNet.valeur,
            sexe,
            preference_mixite: preferenceMixite,
            classement_federal: classementFederal,
            optin_whatsapp_communaute: optinCommunaute,
            ...metadonneesLieu(lieu),
          },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(cheminApresConfirmationEmail(next))}`,
        },
      });

      if (signUpError) {
        setErrors([traduireErreurSupabase(signUpError.message)]);
        return;
      }

      memoriserDerniereMethode("email");
      setSuccess(true);
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div className="page">
        <div className="auth-page">
        <h1 className="page-title auth-title">Vérifiez votre boîte mail</h1>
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
      </div>
    );
  }

  return (
    <div className="page">
      <div className="auth-page">
      <h1 className="page-title auth-title">Créer un compte</h1>
      <p className="auth-lead">
        Un clic sur l&apos;un de ces boutons crée votre compte. Vous indiquerez ensuite votre club
        ou votre ville.
      </p>
      <AuthOAuth
        facebookArriveBientot={facebookArriveBientot}
        invitation={next.startsWith("/i/")}
        intention="inscription"
        marquerDerniere={false}
      />
      <SeparateurAuth marquerDerniere={false}>ou avec un email</SeparateurAuth>
      <form
        onSubmit={handleSubmit}
        className="form-stack"
      >
        <h2 className="section-title section-title--sm">Identité</h2>

        <div className="field-row">
          <label className="field">
            <span>Prénom</span>
            <input type="text" value={prenom} onChange={(e) => setPrenom(e.target.value)} required />
          </label>
          <label className="field">
            <span>Nom</span>
            <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} required />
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
          <p className="text-note">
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
              Uniquement non-mixtes (contre des personnes du même sexe)
            </button>
          </div>
        </div>

        <div className="field">
          <span>Lieu de jeu</span>
          <ChoixLieu
            rechercher={rechercherClubs}
            rechercherVilles={rechercherVilles}
            communes={communes}
            onChange={setLieu}
            onCodePostalModifie={() => setCommunes([])}
            resoudre={preparerLieu}
            quandCreationFiche="à la validation de votre inscription"
          />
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

        <p className="text-note">
          Le mot de passe doit contenir au moins 12 caractères, une majuscule, une minuscule, un
          chiffre et un caractère spécial.
        </p>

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
        <p className="text-note form-help">
          {next.startsWith("/i/")
            ? "Sert de cote de départ pour le match que vous allez valider (sinon 1100). Modifiable plus tard depuis « Mon profil » tant que vous n'avez pas encore joué de match."
            : "Sert uniquement à calculer votre ELO de départ — modifiable plus tard depuis « Mon profil » tant que vous n'avez pas encore joué de match."}
        </p>

        <label className="field-checkbox">
          <input
            type="checkbox"
            checked={optinCommunaute}
            onChange={(e) => setOptinCommunaute(e.target.checked)}
          />
          Rejoindre la communauté WhatsApp Openranking (facultatif)
        </label>
        <p className="text-note form-help">
          Vous recevrez le lien d&apos;invitation par email après confirmation de votre compte.
          Vous pourrez retirer ce consentement à tout moment depuis « Mon profil ».
        </p>

        {errors.length > 0 && (
          <ul className="form-errors" role="alert">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}

        <button className={`cta cta--accent${loading ? " pill--loading" : ""}`} type="submit" disabled={loading} aria-busy={loading}>
          {loading && <span className="spinner" aria-hidden="true" />}
          {loading ? "Création en cours…" : "Créer un compte"}
        </button>
      </form>
      <p className="auth-followup">
        Déjà un compte ?{" "}
        <Link href={next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login"}>
          Se connecter
        </Link>
      </p>
      </div>
    </div>
  );
}
