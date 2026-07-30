"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { scoreErreur, scoreErreurAbandon, scoreFormatHelp, vainqueurAbandon, vainqueurScore } from "@/lib/score";

export type ScoreEntryPlayer = { id: string; nom: string };

/**
 * Formulaire de saisie de score partagé par tous les écrans (propose/valide
 * ses propres matchs, contre-propose, saisie organisateur) : contrôle de
 * format, bulle d'aide, et popup de confirmation explicite avant envoi —
 * "Victoire de X sur Y 6-4 6-3 ?" plutôt qu'un envoi silencieux.
 *
 * Le score se saisit toujours dans l'ordre joueur1 puis joueur2 — pour
 * self-entry/contre-proposition l'appelant passe toujours "Vous" en
 * position joueur1 (moiId), pour la saisie organisateur les deux vrais noms
 * dans l'ordre joueur1_id/joueur2_id. L'indice d'ordre affiche "Vous" via
 * moiId, mais le popup de confirmation utilise toujours les noms réels
 * (joueur1.nom/joueur2.nom), jamais "Vous". Le vainqueur est déterminé
 * automatiquement à partir du score (cf. vainqueurScore, src/lib/score.ts)
 * — il n'y a donc pas de sélecteur de vainqueur : un joueur peut saisir son
 * propre score même s'il a perdu (corrigé 2026-07-29 — avant ça, celui qui
 * saisissait était toujours déclaré vainqueur quel que soit le score
 * entré). En cas d'abandon en cours de match, le score peut être incomplet
 * (ex. "6-2 2-0") : la case "Abandon" relâche la validation du format et le
 * vainqueur est l'autre joueur, quel que soit le score (vainqueurAbandon).
 */
export function ScoreEntryForm({
  matchId,
  action,
  joueur1,
  joueur2,
  moiId,
  submitLabel = "Saisir le score",
  buttonClassName = "pill pill--primary",
  hiddenFields,
}: {
  matchId: string;
  action: (formData: FormData) => void;
  /** Joueur dont les jeux se saisissent en premier dans chaque set. */
  joueur1: ScoreEntryPlayer;
  joueur2: ScoreEntryPlayer;
  /** Id de l'utilisateur connecté, si c'est l'un des deux joueurs — affiche
   * "Vous" à sa place dans l'indice d'ordre de saisie et le sélecteur
   * d'abandon (jamais dans le popup de confirmation). Omis pour la saisie
   * organisateur, qui n'est pas un joueur. */
  moiId?: string;
  submitLabel?: string;
  buttonClassName?: string;
  /** Champs cachés additionnels transmis au form de confirmation (ex.
   * tournament_id pour revalidatePath côté organisateur). */
  hiddenFields?: Record<string, string>;
}) {
  const [score, setScore] = useState("");
  const [abandon, setAbandon] = useState(false);
  const [abandonParId, setAbandonParId] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  const scoreTrim = score.trim();
  const label = (j: ScoreEntryPlayer) => (moiId && j.id === moiId ? "Vous" : j.nom);

  function demanderConfirmation(e: React.FormEvent) {
    e.preventDefault();
    if (abandon) {
      const raison = scoreErreurAbandon(scoreTrim);
      if (raison) {
        setErreur(raison);
        return;
      }
      if (!abandonParId) {
        setErreur("Précisez qui a abandonné.");
        return;
      }
    } else {
      const raison = scoreErreur(scoreTrim);
      if (raison) {
        setErreur(raison);
        return;
      }
    }
    setErreur(null);
    setConfirmation(true);
  }

  const vainqueurId =
    abandon && abandonParId
      ? vainqueurAbandon(abandonParId, joueur1.id, joueur2.id)
      : vainqueurScore(scoreTrim, joueur1.id, joueur2.id);
  const vainqueur = vainqueurId === joueur1.id ? joueur1 : joueur2;
  const perdant = vainqueurId === joueur1.id ? joueur2 : joueur1;

  return (
    <>
      <form onSubmit={demanderConfirmation} className="stack-col">
        <label className="field">
          <span>
            Score
            <span
              className="help-bubble"
              title={scoreFormatHelp(label(joueur1), label(joueur2))}
              aria-label="Aide sur le format du score"
            >
              ?
            </span>
          </span>
          <div className="score-order-hint">
            {label(joueur1)} <span className="sub">puis</span> {label(joueur2)}
          </div>
          <input
            value={score}
            onChange={(e) => {
              setScore(e.target.value);
              setErreur(null);
            }}
            placeholder="ex. 6-4 3-6 7-5"
          />
        </label>
        <label className="field-checkbox">
          <input
            type="checkbox"
            checked={abandon}
            onChange={(e) => {
              setAbandon(e.target.checked);
              setAbandonParId(null);
              setErreur(null);
            }}
          />
          <span>Abandon en cours de match</span>
        </label>
        {abandon && (
          <div className="field">
            <span>Qui a abandonné ?</span>
            <div className="pill-toggle">
              <button
                type="button"
                className={`pill pill--sm ${abandonParId === joueur1.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => setAbandonParId(joueur1.id)}
              >
                {label(joueur1)}
              </button>
              <button
                type="button"
                className={`pill pill--sm ${abandonParId === joueur2.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => setAbandonParId(joueur2.id)}
              >
                {label(joueur2)}
              </button>
            </div>
          </div>
        )}
        {erreur && <p className="text-note field-error">{erreur}</p>}
        <button type="submit" className={buttonClassName} style={{ alignSelf: "flex-start" }}>
          {submitLabel}
        </button>
      </form>

      {confirmation &&
        vainqueurId &&
        createPortal(
          // Portail vers document.body plutôt qu'un rendu en place : .page a
          // une animation CSS sur `transform` (rise, cf. globals.css) qui,
          // même terminée, transforme .page en containing block pour ses
          // descendants position:fixed — sans portail, le backdrop se
          // limiterait à la hauteur de .page au lieu de couvrir tout le
          // viewport.
          <div className="modal-backdrop" onClick={() => setConfirmation(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <p className="modal-title">Confirmer le résultat</p>
              <p>
                Victoire de <strong>{vainqueur.nom}</strong> sur <strong>{perdant.nom}</strong>{" "}
                {abandon ? <>par abandon ({scoreTrim})</> : scoreTrim}
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
                  <input type="hidden" name="match_id" value={matchId} />
                  <input type="hidden" name="score" value={scoreTrim} />
                  {abandon && abandonParId && <input type="hidden" name="abandon_par_id" value={abandonParId} />}
                  {hiddenFields &&
                    Object.entries(hiddenFields).map(([name, value]) => (
                      <input key={name} type="hidden" name={name} value={value} />
                    ))}
                  <button type="submit" className="pill pill--primary">
                    Confirmer
                  </button>
                </form>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
