"use client";

import { useState } from "react";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { seedBracket, seedPools, type Pool, type BracketResult, type SeedablePlayer } from "@/lib/tournament-seeding";

export function TournamentGeneratePanel({
  tournamentId,
  format,
  poolSize,
  participants,
  generateAction,
}: {
  tournamentId: string;
  format: "poule" | "elimination_directe";
  poolSize: number | null;
  participants: (SeedablePlayer & { nom: string })[];
  generateAction: (formData: FormData) => void;
}) {
  const [preview, setPreview] = useState<{ pools?: Pool[]; bracket?: BracketResult } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nomParUserId = new Map(participants.map((p) => [p.userId, p.nom]));

  function calculer() {
    setError(null);
    try {
      if (format === "poule") {
        setPreview({ pools: seedPools(participants, poolSize ?? 4) });
      } else {
        setPreview({ bracket: seedBracket(participants) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible de calculer le tirage");
      setPreview(null);
    }
  }

  return (
    <div className="card generate-panel">
      <div className="card-head-row">
        <div className="list-heading">Générer {format === "poule" ? "les poules" : "le tableau"}</div>
        <button type="button" className="pill pill--outline pill--sm" onClick={calculer}>
          Calculer le tirage
        </button>
      </div>
      <p className="text-note">
        Le tirage est calculé par niveau (ELO) — {format === "poule" ? "répartition en poules équilibrées" : "têtes de série et exempts selon la méthode traditionnelle"}.
        Une fois confirmé, la liste des participants est verrouillée.
      </p>

      {error && <p className="text-note field-error">{error}</p>}

      {preview?.pools && (
        <div className="generate-preview">
          {preview.pools.map((pool) => (
            <div key={pool.nom} className="generate-preview-pool">
              <div className="pool-title">{pool.nom}</div>
              <ul>
                {pool.participants.map((p) => (
                  <li key={p.userId}>{nomParUserId.get(p.userId) ?? p.userId}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {preview?.bracket && (
        <div className="generate-preview">
          <p className="text-note">
            {preview.bracket.entries.filter((e) => e.teteDeSerie).length} exempt(s) ·{" "}
            {preview.bracket.matches.filter((m) => m.round === 1).length} match(s) de 1er tour
          </p>
          <ul>
            {preview.bracket.entries
              .sort((a, b) => a.bracketPosition - b.bracketPosition)
              .map((e) => (
                <li key={e.userId}>
                  {nomParUserId.get(e.userId) ?? e.userId}
                  {e.teteDeSerie ? " — tête de série" : ""}
                </li>
              ))}
          </ul>
        </div>
      )}

      {preview && (
        <form action={generateAction} style={{ marginTop: 12 }}>
          <input type="hidden" name="tournament_id" value={tournamentId} />
          <input type="hidden" name="format" value={format} />
          {preview.pools && <input type="hidden" name="pools" value={JSON.stringify(preview.pools)} />}
          {preview.bracket && <input type="hidden" name="bracket" value={JSON.stringify(preview.bracket)} />}
          <ConfirmSubmitButton
            label="Confirmer la génération"
            pendingLabel="Génération…"
            className="cta cta--primary"
          />
        </form>
      )}
    </div>
  );
}
