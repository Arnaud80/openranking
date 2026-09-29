"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";

/**
 * Bouton + popup de confirmation pour la suppression de compte — réutilise
 * exactement le pattern de ScoreEntryForm (src/components/score-entry-form.tsx) :
 * createPortal(..., document.body) plutôt qu'un rendu en place, car .page a
 * une animation CSS sur `transform` (rise, cf. globals.css) qui, même
 * terminée, transforme .page en containing block pour ses descendants
 * position:fixed — sans portail, le backdrop se limiterait à la hauteur de
 * .page au lieu de couvrir tout le viewport.
 */
export function DeleteAccountButton({ action }: { action: () => void }) {
  const [confirmation, setConfirmation] = useState(false);

  return (
    <>
      <button type="button" className="pill pill--outline" onClick={() => setConfirmation(true)}>
        Supprimer mon compte
      </button>

      {confirmation &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Supprimer définitivement votre compte ?</p>
              <p>
                Vous ne pourrez plus vous connecter avec ce compte. Vos informations personnelles
                (nom, prénom, email, téléphone, WhatsApp, Facebook, club, lieu de jeu, code postal,
                commune, numéro de licence) seront
                effacées, vos défis en attente annulés/refusés et vos matchs en cours annulés.
                Votre historique de matchs déjà validés et votre classement resteront visibles pour
                les autres joueurs (affichés sous « Joueur supprimé »), car ils font partie de leur
                propre historique.
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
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
