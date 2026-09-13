"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";

/**
 * Bouton + popup de confirmation pour mettre un match en litige — même
 * pattern que DeleteAccountButton/DeleteTournamentButton : createPortal(...,
 * document.body) car .page a une animation CSS sur `transform` (rise, cf.
 * globals.css) qui, même terminée, transforme .page en containing block
 * pour ses descendants position:fixed. Le déclencheur reprend le style
 * .btn-link-light déjà utilisé ici avant l'ajout de cette confirmation,
 * puisqu'il s'affiche sur .score-card (fond vert foncé).
 */
export function DisputeMatchButton({ matchId, action }: { matchId: string; action: (formData: FormData) => void }) {
  const [confirmation, setConfirmation] = useState(false);

  return (
    <>
      <button type="button" className="btn-link-light" onClick={() => setConfirmation(true)}>
        Mettre en litige
      </button>

      {confirmation &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Mettre ce match en litige ?</p>
              <p>
                Le match sera annulé et exclu du calcul du classement ELO — cette action est
                irréversible. Votre adversaire sera prévenu par email. Si vous vous êtes trompé de
                score ou de vainqueur, préférez plutôt une contre-proposition.
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
                  <input type="hidden" name="match_id" value={matchId} />
                  <ConfirmSubmitButton label="Confirmer le litige" pendingLabel="Enregistrement…" />
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
