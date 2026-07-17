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
      style={{ display: "flex", flexDirection: "column", gap: "0.5rem", maxWidth: 320 }}
    >
      <label htmlFor="new-password">Nouveau mot de passe</label>
      <input
        id="new-password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />

      <label htmlFor="confirm-new-password">Confirmer le nouveau mot de passe</label>
      <input
        id="confirm-new-password"
        type="password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        required
      />

      <p style={{ color: "var(--text-3)", fontSize: "0.85rem" }}>
        Au moins 12 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial.
      </p>

      {errors.length > 0 && (
        <ul style={{ color: "var(--down)", margin: 0, paddingLeft: "1.2rem" }}>
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
      {success && <p style={{ color: "var(--up)" }}>Mot de passe mis à jour.</p>}

      <button className="btn-primary" type="submit" disabled={loading}>
        {loading ? "Enregistrement…" : "Changer le mot de passe"}
      </button>
    </form>
  );
}
