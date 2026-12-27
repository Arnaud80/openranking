"use client";

import { useRef, useState } from "react";
import { formatElo } from "@/lib/format";
import { libelleDistance } from "@/lib/geo";
import { Avatar } from "./avatar";

/** Après un ajout, le bouton "Changer"/"×" peut apparaître exactement là où
 * le doigt/curseur vient de cliquer (la liste de suggestions est remplacée
 * en place par la vue sélectionnée) — un second évènement clic natif fantôme
 * (observé y compris avec de vrais clics souris, ~2ms après le premier)
 * atterrit alors dessus et annule instantanément la sélection. On ignore
 * donc tout retrait survenant trop vite après un ajout. */
const DELAI_ANTI_CLIC_FANTOME_MS = 400;

export type SearchableJoueur = {
  userId: string;
  nom: string;
  elo: number;
  classementFederal: string | null;
  sexe?: "F" | "M" | null;
  preferenceMixite?: "peu_importe" | "non_mixte";
  avatarUrl?: string | null;
  distanceKm?: number | null;
};

/** Recherche + sélection de joueurs par prénom ou nom, avec puces
 * pour la sélection en cours — remplace une liste à cases à cocher qui ne
 * passait pas à l'échelle avec beaucoup de joueurs. En mode `single`, une
 * seule sélection à la fois : choisir un joueur remplace la sélection
 * précédente et referme la recherche (combobox adversaire). */
export function PlayerSearchPicker({
  joueurs,
  selected,
  onChange,
  inputId,
  single = false,
}: {
  joueurs: SearchableJoueur[];
  selected: string[];
  onChange: (selected: string[]) => void;
  inputId: string;
  single?: boolean;
}) {
  const [query, setQuery] = useState("");
  const dernierAjoutAt = useRef(0);

  const selectedSet = new Set(selected);
  const nomParUserId = new Map(joueurs.map((j) => [j.userId, j.nom]));
  const avatarParUserId = new Map(joueurs.map((j) => [j.userId, j.avatarUrl]));

  const requete = query.trim().toLowerCase();
  const suggestions =
    requete.length > 0
      ? joueurs
          .filter(
            (j) =>
              !selectedSet.has(j.userId) && j.nom.toLowerCase().includes(requete)
          )
          .slice(0, 8)
      : [];

  function ajouter(userId: string) {
    dernierAjoutAt.current = Date.now();
    onChange(single ? [userId] : [...selected, userId]);
    setQuery("");
  }

  function retirer(userId: string) {
    if (Date.now() - dernierAjoutAt.current < DELAI_ANTI_CLIC_FANTOME_MS) return;
    onChange(selected.filter((id) => id !== userId));
  }

  if (single && selected.length > 0) {
    const id = selected[0];
    return (
      <div className="player-pick-row player-pick-row--selected">
        <Avatar url={avatarParUserId.get(id)} nom={nomParUserId.get(id) ?? ""} size={30} />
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
        id={inputId}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Rechercher un joueur (prénom, nom)"
      />
      {suggestions.length > 0 && (
        <div className="player-pick-list">
          {suggestions.map((j) => {
            const distance = libelleDistance(j.distanceKm);
            return (
            <button
              key={j.userId}
              type="button"
              className="player-pick-row player-pick-row--suggestion"
              onClick={() => ajouter(j.userId)}
            >
              <Avatar url={j.avatarUrl} nom={j.nom} size={30} />
              <span className="player-pick-name">
                {j.nom}
                {j.sexe && <span className="text-note"> · {j.sexe === "F" ? "Féminin" : "Masculin"}</span>}
              </span>
              <span
                className="text-note"
                title={j.classementFederal ? `Classement fédéral : ${j.classementFederal}` : undefined}
              >
                ELO {formatElo(j.elo)}
                {distance ? ` · ${distance}` : ""}
              </span>
            </button>
            );
          })}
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
