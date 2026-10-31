"use client";

import { useFormStatus } from "react-dom";
import { libelleChoixPhaseFinale, notePhaseFinale } from "@/lib/phase-finale";

/**
 * Pastilles de la phase finale, sur la page du tournoi en mode édition.
 * L'élimination directe est la première option, comme à la création.
 * Le clic sur l'autre choix enregistre tout de suite.
 */
export function PhaseFinaleChoix({
  tournamentId,
  phaseFinale,
  action,
}: {
  tournamentId: string;
  phaseFinale: boolean;
  action: (formData: FormData) => void;
}) {
  return (
    <form action={action} style={{ marginTop: 8 }}>
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <div className="field">
        <span>Phase finale</span>
        <Boutons phaseFinale={phaseFinale} />
        <p className="text-note">{notePhaseFinale(phaseFinale)}</p>
      </div>
    </form>
  );
}

function Boutons({ phaseFinale }: { phaseFinale: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="pill-toggle">
      <button
        type={phaseFinale ? "button" : "submit"}
        name="phase_finale"
        value="1"
        disabled={pending}
        aria-pressed={phaseFinale}
        className={`pill pill--sm ${phaseFinale ? "pill--primary" : "pill--outline"}${pending && !phaseFinale ? " pill--loading" : ""}`}
      >
        {pending && !phaseFinale && <span className="spinner" aria-hidden="true" />}
        {libelleChoixPhaseFinale(true)}
      </button>
      <button
        type={phaseFinale ? "submit" : "button"}
        name="phase_finale"
        value="0"
        disabled={pending}
        aria-pressed={!phaseFinale}
        className={`pill pill--sm ${phaseFinale ? "pill--outline" : "pill--primary"}${pending && phaseFinale ? " pill--loading" : ""}`}
      >
        {pending && phaseFinale && <span className="spinner" aria-hidden="true" />}
        {libelleChoixPhaseFinale(false)}
      </button>
    </div>
  );
}
