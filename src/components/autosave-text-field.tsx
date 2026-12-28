"use client";

import { useEffect, useRef, useState } from "react";
import type { RunSave, SaveResult } from "./profile-status";

/** Champ texte qui s'enregistre seul, sans bouton : un debounce pendant la
 * frappe, et un enregistrement immédiat au blur pour ne pas faire attendre
 * l'utilisateur s'il quitte le champ avant la fin du délai. `run` vient du
 * `useSectionStatus()` de la carte parente (src/components/profile-status.tsx) :
 * plusieurs champs d'une même carte partagent ainsi un seul statut. */
export function AutosaveTextField({
  ariaLabel,
  placeholder,
  defaultValue,
  type = "text",
  save,
  run,
  delay = 700,
}: {
  ariaLabel: string;
  placeholder?: string;
  defaultValue: string;
  type?: string;
  save: (value: string) => Promise<SaveResult>;
  run: RunSave;
  delay?: number;
}) {
  const [value, setValue] = useState(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const lastSavedRef = useRef(defaultValue);

  function flush(next: string) {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (next === lastSavedRef.current) return;
    lastSavedRef.current = next;
    void run(() => save(next));
  }

  function schedule(next: string) {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => flush(next), delay);
  }

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return (
    <input
      type={type}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        schedule(e.target.value);
      }}
      onBlur={() => flush(value)}
    />
  );
}
