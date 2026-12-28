"use client";

import type { RunSave, SaveResult } from "./profile-status";

/** Liste déroulante qui s'enregistre seule au changement, sans bouton ni
 * debounce — un choix dans une liste est un geste discret, contrairement à
 * la frappe dans un champ texte (cf. AutosaveTextField). Même contrat `run`
 * que les autres champs autosave d'une carte /profile. */
export function AutosaveSelectField({
  ariaLabel,
  defaultValue,
  options,
  save,
  run,
}: {
  ariaLabel: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  save: (value: string) => Promise<SaveResult>;
  run: RunSave;
}) {
  return (
    <select
      aria-label={ariaLabel}
      defaultValue={defaultValue}
      onChange={(e) => {
        void run(() => save(e.target.value));
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
