"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { isScoreValide, SCORE_FORMAT_HELP } from "@/lib/score";

export type ScoreEntryPlayer = { id: string; nom: string };

/**
 * Formulaire de saisie de score partagé par tous les écrans (propose/valide
 * ses propres matchs, contre-propose, saisie organisateur) : contrôle de
 * format, bulle d'aide, et popup de confirmation explicite avant envoi —
 * "Victoire de X sur Y 6-4 6-3 ?" plutôt qu'un envoi silencieux.
 */
export function ScoreEntryForm({
  matchId,
  action,
  joueur1,
  joueur2,
  vainqueurFixe,
  submitLabel = "Saisir le score",
  buttonClassName = "pill pill--primary",
  hiddenFields,
}: {
  matchId: string;
  action: (formData: FormData) => void;
  joueur1: ScoreEntryPlayer;
  joueur2: ScoreEntryPlayer;
  /** Si fourni (l'utilisateur saisit son propre résultat), le vainqueur est
   * déjà connu — pas de sélecteur affiché, cf. convention "vainqueur_id =
   * propose_par_id" du parcours propose/valide standard. */
  vainqueurFixe?: string;
  submitLabel?: string;
  buttonClassName?: string;
  /** Champs cachés additionnels transmis au form de confirmation (ex.
   * tournament_id pour revalidatePath côté organisateur). */
  hiddenFields?: Record<string, string>;
}) {
  const [score, setScore] = useState("");
  const [vainqueurId, setVainqueurId] = useState(vainqueurFixe ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  const scoreTrim = score.trim();

  function demanderConfirmation(e: React.FormEvent) {
    e.preventDefault();
    if (!isScoreValide(scoreTrim)) {
      setErreur("Format de score invalide — exemple : 6-4 3-6 7-5");
      return;
    }
    if (!vainqueurId) {
      setErreur("Sélectionnez le vainqueur du match.");
      return;
    }
    setErreur(null);
    setConfirmation(true);
  }

  const vainqueur = vainqueurId === joueur1.id ? joueur1 : joueur2;
  const perdant = vainqueurId === joueur1.id ? joueur2 : joueur1;

  return (
    <>
      <form onSubmit={demanderConfirmation} className="stack-col">
        {!vainqueurFixe && (
          <div className="field">
            <span>Vainqueur</span>
            <div className="pill-toggle">
              <button
                type="button"
                className={`pill pill--sm ${vainqueurId === joueur1.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => setVainqueurId(joueur1.id)}
              >
                {joueur1.nom}
              </button>
              <button
                type="button"
                className={`pill pill--sm ${vainqueurId === joueur2.id ? "pill--primary" : "pill--outline"}`}
                onClick={() => setVainqueurId(joueur2.id)}
              >
                {joueur2.nom}
              </button>
            </div>
          </div>
        )}
        <label className="field">
          <span>
            Score
            <span className="help-bubble" title={SCORE_FORMAT_HELP} aria-label="Aide sur le format du score">
              ?
            </span>
          </span>
          <input
            value={score}
            onChange={(e) => {
              setScore(e.target.value);
              setErreur(null);
            }}
            placeholder="ex. 6-4 3-6 7-5"
          />
        </label>
        {erreur && <p className="text-note field-error">{erreur}</p>}
        <button type="submit" className={buttonClassName} style={{ alignSelf: "flex-start" }}>
          {submitLabel}
        </button>
      </form>

      {confirmation &&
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
                Victoire de <strong>{vainqueur.nom}</strong> sur <strong>{perdant.nom}</strong> {scoreTrim}
              </p>
              <div className="modal-actions">
                <button type="button" className="pill pill--outline" onClick={() => setConfirmation(false)}>
                  Annuler
                </button>
                <form action={action}>
                  <input type="hidden" name="match_id" value={matchId} />
                  <input type="hidden" name="score" value={scoreTrim} />
                  <input type="hidden" name="vainqueur_id" value={vainqueurId} />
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
