"use client";

import { useCallback, useRef, useState } from "react";

export type SaveResult = { ok: true } | { ok: false; erreur: string };
export type Status = "idle" | "saving" | "saved" | "error";
export type RunSave = (save: () => Promise<SaveResult>) => Promise<SaveResult>;

/** Statut de sauvegarde d'une carte de /profile : plusieurs champs d'une même
 * carte (ex. prénom + nom dans "Identité") peuvent sauvegarder en
 * parallèle, d'où le compteur de sauvegardes en cours plutôt qu'un simple
 * booléen — la carte ne repasse à "Sauvegardé" que lorsque la dernière
 * sauvegarde en vol se termine, et une erreur reste affichée tant qu'une
 * nouvelle tentative n'a pas réussi. Un hook par carte (pas un contexte
 * partagé) : chaque carte a son propre statut, indépendant des autres.
 */
export function useSectionStatus() {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const enCours = useRef(0);

  const run = useCallback<RunSave>(async (save) => {
    enCours.current += 1;
    setStatus("saving");
    try {
      const result = await save();
      enCours.current = Math.max(0, enCours.current - 1);
      if (!result.ok) {
        setMessage(result.erreur);
        setStatus("error");
      } else if (enCours.current === 0) {
        setMessage(null);
        setStatus("saved");
      }
      return result;
    } catch {
      enCours.current = Math.max(0, enCours.current - 1);
      const erreur = "Erreur inattendue lors de l'enregistrement.";
      setMessage(erreur);
      setStatus("error");
      return { ok: false, erreur } as SaveResult;
    }
  }, []);

  const apaiser = useCallback(() => {
    if (enCours.current > 0) return;
    setMessage(null);
    setStatus("idle");
  }, []);

  return { status, message, run, apaiser };
}

const LIBELLES: Record<Exclude<Status, "idle">, string> = {
  saving: "Enregistrement…",
  saved: "✓ Sauvegardé",
  error: "Erreur d'enregistrement",
};

export function SectionStatusBadge({ status }: { status: Status }) {
  if (status === "idle") return null;
  return <span className={`section-status section-status--${status}`}>{LIBELLES[status]}</span>;
}

/** Détail de l'erreur en cours, affiché sous les champs de la carte — le
 * badge seul ("Erreur d'enregistrement") ne dit pas *quel* champ a échoué ni
 * pourquoi (ex. "Le prénom est obligatoire."). */
export function SectionStatusError({ status, message }: { status: Status; message: string | null }) {
  if (status !== "error" || !message) return null;
  return (
    <p className="text-note" style={{ color: "var(--down)" }}>
      {message}
    </p>
  );
}
