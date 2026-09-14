"use client";

import { useEffect, useState } from "react";

export function InvitationLinkBox({
  link,
  title = "Invitation Openranking",
}: {
  link: string;
  title?: string;
}) {
  const [canShare, setCanShare] = useState(false);
  const [copie, setCopie] = useState(false);

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  async function copier() {
    try {
      await navigator.clipboard.writeText(link);
      setCopie(true);
      window.setTimeout(() => setCopie(false), 2000);
    } catch {
      /* clipboard indisponible (HTTP non sécurisé, permission) — le champ reste sélectionnable. */
    }
  }

  async function partager() {
    try {
      await navigator.share({ title, text: title, url: link });
    } catch {
      /* L'utilisateur a annulé la feuille système — rien à signaler. */
    }
  }

  return (
    <div className="stack-col">
      <div className="field-row">
        <input type="text" readOnly value={link} aria-label="Lien d'invitation" />
        <button type="button" className="pill pill--outline pill--sm" onClick={copier}>
          {copie ? "Copié" : "Copier"}
        </button>
        {canShare && (
          <button type="button" className="pill pill--outline pill--sm" onClick={partager}>
            Partager
          </button>
        )}
      </div>
    </div>
  );
}
