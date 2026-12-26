"use client";

import { useState } from "react";
import { validatePassword } from "@/lib/password";
import type { SaveResult } from "@/components/profile-status";

export function ChangePasswordForm(props: {
  motDePasseActuelRequis: boolean;
  save: (motDePasseActuel: string, nouveauMotDePasse: string) => Promise<SaveResult>;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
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
    if (props.motDePasseActuelRequis && !currentPassword) {
      formErrors.push("Saisissez votre mot de passe actuel.");
    }
    if (formErrors.length > 0) {
      setErrors(formErrors);
      return;
    }

    setLoading(true);
    try {
      // Aucune écriture Auth depuis le navigateur : la Server Action dérive
      // l'identité de getUser(), revérifie le mot de passe actuel ou la
      // connexion OAuth récente, puis valide aussi la complexité côté serveur.
      const resultat = await props.save(currentPassword, password);
      if (!resultat.ok) {
        setErrors([resultat.erreur]);
        return;
      }
      setSuccess(true);
      setCurrentPassword("");
      setPassword("");
      setConfirmPassword("");
    } catch {
      setErrors(["Erreur : impossible de changer le mot de passe."]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="form-stack form-stack--compact">
      {props.motDePasseActuelRequis && (
        <>
          <label htmlFor="current-password">Mot de passe actuel</label>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </>
      )}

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
        {!props.motDePasseActuelRequis &&
          " Pour un compte OAuth sans mot de passe, une connexion de moins de 24 h est requise."}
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
