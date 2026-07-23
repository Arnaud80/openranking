"use client";

import { useState } from "react";
import { initiales } from "@/lib/format";

type Joueur = { userId: string; pseudo: string; elo: number };

function isEmailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function TournamentInvitePanel({
  tournamentId,
  joueurs,
  inviteAction,
}: {
  tournamentId: string;
  joueurs: Joueur[];
  inviteAction: (formData: FormData) => void;
}) {
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);

  function togglePlayer(userId: string) {
    setSelectedPlayers((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]));
  }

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
        <div className="list-heading">Joueurs OpenRanking</div>
        <div className="player-pick-list">
          {joueurs.length === 0 && <p className="text-note">Aucun autre joueur disponible à inviter.</p>}
          {joueurs.map((j) => (
            <label key={j.userId} className="player-pick-row">
              <input
                type="checkbox"
                checked={selectedPlayers.includes(j.userId)}
                onChange={() => togglePlayer(j.userId)}
              />
              <span className="avatar avatar--30">{initiales(j.pseudo)}</span>
              <span className="player-pick-name">{j.pseudo}</span>
              <span className="text-note">ELO {Math.round(j.elo)}</span>
            </label>
          ))}
        </div>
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
