"use client";

import { useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";
import { MESSAGE_DEFI_MAX } from "@/lib/challenge-message";

export function ChallengeOpponentForm({
  joueurs,
  envoyerDefi,
}: {
  joueurs: SearchableJoueur[];
  envoyerDefi: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const adversaire = joueurs.find((j) => j.userId === selected[0]);

  return (
    <form action={envoyerDefi} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <label className="field">
        <span>Choisir un adversaire</span>
        <PlayerSearchPicker joueurs={joueurs} selected={selected} onChange={setSelected} single />
      </label>
      <label className="field">
        <span>Message personnel (optionnel)</span>
        <textarea
          name="message"
          rows={3}
          maxLength={MESSAGE_DEFI_MAX}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Dispo samedi matin au club ?"
        />
        <span className="text-note" style={{ fontWeight: 500 }}>
          Joint à l&apos;email de notification et affiché avec le défi. {message.length}/{MESSAGE_DEFI_MAX}
        </span>
      </label>
      <button className="cta cta--primary" type="submit" disabled={selected.length === 0}>
        {adversaire ? `Envoyer le défi à ${adversaire.nom}` : "Envoyer le défi"}
      </button>
    </form>
  );
}
