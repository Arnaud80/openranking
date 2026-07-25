"use client";

import { useState } from "react";
import { formatElo, initiales } from "@/lib/format";

export type SearchableJoueur = {
  userId: string;
  nom: string;
  elo: number;
  classementFederal: string | null;
};

/** Recherche + sélection de joueurs par nom, avec puces pour la sélection en
 * cours — remplace une liste à cases à cocher qui ne passait pas à l'échelle
 * avec beaucoup de joueurs. */
export function PlayerSearchPicker({
  joueurs,
  selected,
  onChange,
}: {
  joueurs: SearchableJoueur[];
  selected: string[];
  onChange: (selected: string[]) => void;
}) {
  const [query, setQuery] = useState("");

  const selectedSet = new Set(selected);
  const nomParUserId = new Map(joueurs.map((j) => [j.userId, j.nom]));

  const requete = query.trim().toLowerCase();
  const suggestions =
    requete.length > 0
      ? joueurs.filter((j) => !selectedSet.has(j.userId) && j.nom.toLowerCase().includes(requete)).slice(0, 8)
      : [];

  function ajouter(userId: string) {
    onChange([...selected, userId]);
    setQuery("");
  }

  function retirer(userId: string) {
    onChange(selected.filter((id) => id !== userId));
  }

  return (
    <div>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Rechercher un joueur (prénom, nom)"
      />
      {suggestions.length > 0 && (
        <div className="player-pick-list">
          {suggestions.map((j) => (
            <div key={j.userId} className="player-pick-row" onClick={() => ajouter(j.userId)}>
              <span className="avatar avatar--30">{initiales(j.nom)}</span>
              <span className="player-pick-name">{j.nom}</span>
              <span
                className="text-note"
                title={j.classementFederal ? `Classement fédéral : ${j.classementFederal}` : undefined}
              >
                ELO {formatElo(j.elo)}
              </span>
            </div>
          ))}
        </div>
      )}
      {requete.length > 0 && suggestions.length === 0 && (
        <p className="text-note">Aucun joueur trouvé.</p>
      )}
      {selected.length > 0 && (
        <ul className="email-chip-list">
          {selected.map((id) => (
            <li key={id} className="email-chip">
              {nomParUserId.get(id) ?? id}
              <button type="button" onClick={() => retirer(id)} aria-label={`Retirer ${nomParUserId.get(id) ?? id}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
