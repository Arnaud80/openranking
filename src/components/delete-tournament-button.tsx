"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";

/**
 * Bouton + popup de confirmation pour la suppression d'un tournoi par son
 * organisateur — même pattern que DeleteAccountButton
 * (src/components/delete-account-button.tsx) : createPortal(...,
 * document.body) car .page a une animation CSS sur `transform` (rise, cf.
 * globals.css) qui, même terminée, transforme .page en containing block
 * pour ses descendants position:fixed.
 */
export function DeleteTournamentButton({ tournamentId, action }: { tournamentId: string; action: (formData: FormData) => void }) {
  const [confirmation, setConfirmation] = useState(false);

  return (
    <>
      <button type="button" className="pill pill--outline" onClick={() => setConfirmation(true)}>
        Supprimer le tournoi
      </button>

      {confirmation &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Supprimer définitivement ce tournoi ?</p>
              <p>
                Cette action est irréversible. Les participants inscrits seront prévenus par email.
                Les matchs déjà validés resteront dans l&apos;historique et le classement des joueurs
                concernés (ils ne seront simplement plus rattachés à ce tournoi) ; les matchs encore
                en attente d&apos;un résultat seront annulés.
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
                  <input type="hidden" name="tournament_id" value={tournamentId} />
                  <ConfirmSubmitButton label="Confirmer la suppression" pendingLabel="Suppression…" />
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
