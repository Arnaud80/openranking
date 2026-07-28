"use client";

import { useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";

export function ChallengeOpponentForm({
  joueurs,
  envoyerDefi,
}: {
  joueurs: SearchableJoueur[];
  envoyerDefi: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const adversaire = joueurs.find((j) => j.userId === selected[0]);

  return (
    <form action={envoyerDefi} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <label className="field">
        <span>Choisir un adversaire</span>
        <PlayerSearchPicker joueurs={joueurs} selected={selected} onChange={setSelected} single />
      </label>
      {adversaire && <p className="text-note">Défier {adversaire.nom}</p>}
      <button className="cta cta--primary" type="submit" disabled={selected.length === 0}>
        {adversaire ? `Envoyer le défi à ${adversaire.nom}` : "Envoyer le défi"}
      </button>
    </form>
  );
}
