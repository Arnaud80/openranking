"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/password";

function traduireErreurSupabase(message: string): string {
  if (message.includes("New password should be different")) {
    return "Le nouveau mot de passe doit être différent de l'ancien.";
  }
  return `Erreur : ${message}`;
}

export function ChangePasswordForm() {
  const supabase = createClient();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setSuccess(false);

    const formErrors: string[] = [];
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
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrors([traduireErreurSupabase(error.message)]);
        return;
      }
      setSuccess(true);
      setPassword("");
      setConfirmPassword("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="form-stack form-stack--compact"
    >
      <label htmlFor="new-password">Nouveau mot de passe</label>
      <input
        id="new-password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />

      <label htmlFor="confirm-new-password">Confirmer le nouveau mot de passe</label>
      <input
        id="confirm-new-password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        required
      />

      <p className="text-note">
        Au moins 12 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial.
      </p>

      {errors.length > 0 && (
        <ul className="form-errors" role="alert">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
      {success && <p className="form-success" role="status">Mot de passe mis à jour.</p>}

      <button className={`cta cta--accent${loading ? " pill--loading" : ""}`} type="submit" disabled={loading} aria-busy={loading}>
        {loading && <span className="spinner" aria-hidden="true" />}
        {loading ? "Enregistrement…" : "Changer le mot de passe"}
      </button>
    </form>
  );
}
