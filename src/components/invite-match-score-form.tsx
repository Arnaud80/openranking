"use client";

import { useState } from "react";
import { ScoreEntryForm, type ScoreEntryPlayer } from "@/components/score-entry-form";
import { ADVERSAIRE_INVITE_ID } from "@/lib/match-invite";
import { EMAIL_INVITE_MAX } from "@/lib/invite-email";

export function InviteMatchScoreForm({
  auteur,
  envoyerInvitation,
}: {
  auteur: ScoreEntryPlayer;
  envoyerInvitation: (formData: FormData) => void;
}) {
  const [email, setEmail] = useState("");

  return (
    <div className="stack-col">
      <label className="field">
        <span>Email de l&apos;adversaire</span>
        <input
          type="email"
          value={email}
          maxLength={EMAIL_INVITE_MAX}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="joueur@example.com"
          autoComplete="off"
        />
        <span className="text-note">
          Openranking lui envoie le score et un lien pour créer son compte. S&apos;il est déjà
          inscrit, le match lui est proposé directement à valider.
        </span>
      </label>
      <ScoreEntryForm
        action={envoyerInvitation}
        joueur1={auteur}
        joueur2={{ id: ADVERSAIRE_INVITE_ID, nom: "Adversaire" }}
        submitLabel="Envoyer le score et l'invitation"
        formatJeuModifiable
        hiddenFields={{ invite_email: email.trim() }}
      />
    </div>
  );
}
