"use client";

import { useId, useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";

function isEmailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function TournamentInvitePanel({
  tournamentId,
  joueurs,
  inviteAction,
}: {
  tournamentId: string;
  joueurs: SearchableJoueur[];
  inviteAction: (formData: FormData) => void;
}) {
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const rechercheJoueursId = useId();

  function addEmail() {
    const email = emailInput.trim();
    if (!isEmailValide(email)) {
      setEmailError("Adresse email invalide");
      return;
    }
    if (emails.includes(email)) {
      setEmailError("Déjà ajoutée");
      return;
    }
    setEmails((prev) => [...prev, email]);
    setEmailInput("");
    setEmailError(null);
  }

  function removeEmail(email: string) {
    setEmails((prev) => prev.filter((e) => e !== email));
  }

  const rienASoumettre = selectedPlayers.length === 0 && emails.length === 0;

  return (
    <form action={inviteAction} className="stack-col">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      {selectedPlayers.map((id) => (
        <input key={id} type="hidden" name="invite_user_id" value={id} />
      ))}
      {emails.map((email) => (
        <input key={email} type="hidden" name="invite_email" value={email} />
      ))}

      <div>
        <label className="list-heading" htmlFor={rechercheJoueursId}>Joueurs OpenRanking</label>
        {joueurs.length === 0 ? (
          <p className="text-note">Aucun autre joueur disponible à inviter.</p>
        ) : (
          <PlayerSearchPicker
            joueurs={joueurs}
            selected={selectedPlayers}
            onChange={setSelectedPlayers}
            inputId={rechercheJoueursId}
          />
        )}
      </div>

      <div>
        <div className="list-heading">Par email</div>
        <div className="field-row">
          <input
            type="email"
            value={emailInput}
            onChange={(e) => {
              setEmailInput(e.target.value);
              setEmailError(null);
            }}
            placeholder="joueur@example.com"
          />
          <button type="button" className="pill pill--outline pill--sm" onClick={addEmail}>
            + Ajouter
          </button>
        </div>
        {emailError && <p className="text-note field-error">{emailError}</p>}
        {emails.length > 0 && (
          <ul className="email-chip-list">
            {emails.map((email) => (
              <li key={email} className="email-chip">
                {email}
                <button type="button" onClick={() => removeEmail(email)} aria-label={`Retirer ${email}`}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button
        type="submit"
        className="pill pill--primary"
        disabled={rienASoumettre}
        style={{ alignSelf: "flex-start" }}
      >
        Envoyer les invitations
      </button>
    </form>
  );
}
