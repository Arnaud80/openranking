"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";

/**
 * Annule un défi déjà accepté, tant que le match n'a pas de score. Même
 * popup que le litige : createPortal vers document.body, parce que
 * l'animation `rise` de `.page` en fait un containing block pour tout
 * `position: fixed` rendu dedans.
 */
export function AnnulerDefiAccepteButton({
  matchId,
  action,
  label = "Annuler le défi",
}: {
  matchId: string;
  action: (formData: FormData) => void;
  label?: string;
}) {
  const [confirmation, setConfirmation] = useState(false);

  return (
    <>
      <button type="button" className="btn-link" style={{ flexShrink: 0 }} onClick={() => setConfirmation(true)}>
        {label}
      </button>

      {confirmation &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Annuler ce défi ?</p>
              <p>
                Aucun score n&apos;a encore été saisi. Le match sera retiré pour vous deux, et votre
                adversaire sera prévenu. Vous pourrez vous défier à nouveau.
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Garder le défi
                </button>
                <form action={action}>
                  <input type="hidden" name="match_id" value={matchId} />
                  <ConfirmSubmitButton label="Confirmer l'annulation" pendingLabel="Annulation…" />
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
