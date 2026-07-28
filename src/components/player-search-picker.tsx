"use client";

import { useState } from "react";
import { formatElo, initiales } from "@/lib/format";

export type SearchableJoueur = {
  userId: string;
  nom: string;
  pseudo: string;
  elo: number;
  classementFederal: string | null;
};

/** Recherche + sélection de joueurs par prénom, nom ou pseudo, avec puces
 * pour la sélection en cours — remplace une liste à cases à cocher qui ne
 * passait pas à l'échelle avec beaucoup de joueurs. En mode `single`, une
 * seule sélection à la fois : choisir un joueur remplace la sélection
 * précédente et referme la recherche (combobox adversaire). */
export function PlayerSearchPicker({
  joueurs,
  selected,
  onChange,
  single = false,
}: {
  joueurs: SearchableJoueur[];
  selected: string[];
  onChange: (selected: string[]) => void;
  single?: boolean;
}) {
  const [query, setQuery] = useState("");

  const selectedSet = new Set(selected);
  const nomParUserId = new Map(joueurs.map((j) => [j.userId, j.nom]));

  const requete = query.trim().toLowerCase();
  const suggestions =
    requete.length > 0
      ? joueurs
          .filter(
            (j) =>
              !selectedSet.has(j.userId) &&
              (j.nom.toLowerCase().includes(requete) || j.pseudo.toLowerCase().includes(requete))
          )
          .slice(0, 8)
      : [];

  function ajouter(userId: string) {
    onChange(single ? [userId] : [...selected, userId]);
    setQuery("");
  }

  function retirer(userId: string) {
    onChange(selected.filter((id) => id !== userId));
  }

  if (single && selected.length > 0) {
    const id = selected[0];
    return (
      <div className="player-pick-row player-pick-row--selected">
        <span className="avatar avatar--30">{initiales(nomParUserId.get(id) ?? "")}</span>
        <span className="player-pick-name">{nomParUserId.get(id) ?? id}</span>
        <button type="button" className="pill pill--outline pill--sm" onClick={() => retirer(id)}>
          Changer
        </button>
      </div>
    );
  }

  return (
    <div>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Rechercher un joueur (prénom, nom, pseudo)"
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
