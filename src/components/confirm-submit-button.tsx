"use client";

import { useFormStatus } from "react-dom";

/**
 * Bouton de confirmation générique pour un `<form>` dont l'`action` est une
 * Server Action — `useFormStatus` ne peut lire l'état d'un `<form>` que
 * depuis un composant qui en est descendant dans l'arbre React, pas depuis
 * celui qui rend ce `<form>` lui-même, d'où ce sous-composant dédié.
 * Désactive le bouton et affiche `pendingLabel` (spinner inclus) pendant la
 * soumission — évite qu'un bouton semblant inerte le temps de l'aller-retour
 * serveur incite à un double-clic (a déjà provoqué une double notification
 * email pour la saisie de score, rapporté 2026-09-12). Extrait de
 * `ScoreEntryForm` pour être réutilisé par toute popup de confirmation
 * d'action irréversible (litige, suppression de compte/tournoi, ...).
 */
export function ConfirmSubmitButton({
  label,
  pendingLabel = "Enregistrement…",
  className = "pill pill--primary",
}: {
  label: string;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`${className}${pending ? " pill--loading" : ""}`} disabled={pending}>
      {pending && <span className="spinner" aria-hidden="true" />}
      {pending ? pendingLabel : label}
    </button>
  );
}
