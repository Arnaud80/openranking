"use client";

import { useState } from "react";
import { PlayerSearchPicker, type SearchableJoueur } from "@/components/player-search-picker";

/** Sélection de l'adversaire pour un match "non planifié" (cf.
 * declarerMatchNonPlanifie, src/lib/matches.ts) — même PlayerSearchPicker en
 * mode single que ChallengeOpponentForm, mais sans le champ "message"
 * (propre à la table challenges, sans équivalent pour un match déclaré
 * directement) et avec un libellé de bouton dédié. */
export function LogMatchOpponentForm({
  joueurs,
  declarerMatch,
}: {
  joueurs: SearchableJoueur[];
  declarerMatch: (formData: FormData) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const adversaire = joueurs.find((j) => j.userId === selected[0]);

  return (
    <form action={declarerMatch} className="stack-col">
      <input type="hidden" name="opponent_id" value={selected[0] ?? ""} />
      <label className="field">
        <span>Contre qui avez-vous joué ?</span>
        <PlayerSearchPicker joueurs={joueurs} selected={selected} onChange={setSelected} single />
      </label>
      <button className="cta cta--primary" type="submit" disabled={selected.length === 0}>
        {adversaire ? `Déclarer le match contre ${adversaire.nom}` : "Déclarer le match"}
      </button>
    </form>
  );
}
