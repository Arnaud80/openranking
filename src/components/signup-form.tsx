"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/password";
import { optionsClassementFederal } from "@/lib/format";
import type { BaremeClassementFederal } from "@/lib/federal-ranking";

function traduireErreurSupabase(message: string): string {
  if (message.includes("already registered") || message.includes("already been registered")) {
    return "Cette adresse email est déjà utilisée.";
  }
  if (message.includes("Unable to validate email") || message.includes("invalid")) {
    return "Adresse email invalide.";
  }
  return `Erreur : ${message}`;
}

export function SignupForm({ bareme }: { bareme: BaremeClassementFederal[] }) {
  const supabase = createClient();
  const options = optionsClassementFederal(bareme);
  const [pseudo, setPseudo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [classementFederal, setClassementFederal] = useState("");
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
    const passwordCheck = validatePassword(password);
    formErrors.push(...passwordCheck.errors);
    if (password !== confirmPassword) {
      formErrors.push("Les deux mots de passe ne correspondent pas.");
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
          data: { user_name: pseudoTrimmed, classement_federal: classementFederal },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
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
          qu&apos;il contient pour activer votre compte, puis{" "}
          <Link href="/login">connectez-vous</Link>.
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
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 320 }}
      >
        <label htmlFor="pseudo">Pseudo</label>
        <input
          id="pseudo"
          type="text"
          value={pseudo}
          onChange={(e) => setPseudo(e.target.value)}
          required
        />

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
          Sert uniquement à calculer votre ELO de départ — modifiable plus tard depuis « Mon
          profil » tant que vous n&apos;avez pas encore joué de match.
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
        Déjà un compte ? <Link href="/login">Se connecter</Link>
      </p>
    </div>
  );
}
