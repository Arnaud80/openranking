"use client";

import { useState } from "react";

/** Icône presse-papier cliquable : copie `value`, confirme brièvement par un
 * ✓ (1.5s) plutôt qu'une alerte intrusive. `navigator.clipboard` exige un
 * contexte sécurisé (https ou localhost) — silencieusement sans effet sinon,
 * ce qui n'arrive pas en pratique ici (Vercel + dev local). */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copie, setCopie] = useState(false);

  return (
    <button
      type="button"
      className="copy-btn"
      aria-label={label}
      title={label}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          setCopie(true);
          setTimeout(() => setCopie(false), 1500);
        } catch {
          // Presse-papier indisponible (contexte non sécurisé, permission refusée) : pas de fallback, ce n'est pas bloquant.
        }
      }}
    >
      {copie ? (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M4 10.5L8 14.5L16 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="7" y="7" width="10" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
          <path d="M4.5 13V4.5C4.5 3.67157 5.17157 3 6 3H13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
