"use client";

import { useEffect, useId, useState, type FocusEvent } from "react";
import { indexCarrouselDecale } from "@/lib/carousel";
import { PlayerHoverCard } from "@/components/player-hover-card";

export type DernierMatchPublic = {
  id: string;
  score: string;
  vainqueurId: string;
  perdantId: string;
  nomVainqueur: string;
  nomPerdant: string;
  abandon: boolean;
};

const DELAI_ROTATION_MS = 5000;

/**
 * Les trois derniers résultats validés du site. La rotation automatique est
 * suspendue au survol, au focus et via le bouton de pause. Elle ne démarre pas
 * lorsque l'utilisateur demande de réduire les animations.
 */
export function DerniersMatchsCarousel({
  matchs,
  liensJoueurs = true,
}: {
  matchs: DernierMatchPublic[];
  /** Désactivé pour l'exemple statique de /system-design. */
  liensJoueurs?: boolean;
}) {
  const [indexActif, setIndexActif] = useState(0);
  const [pauseManuelle, setPauseManuelle] = useState(false);
  const [survol, setSurvol] = useState(false);
  const [focusDansCarte, setFocusDansCarte] = useState(false);
  const [mouvementReduit, setMouvementReduit] = useState(false);
  const titreId = useId();
  const nombre = matchs.length;
  const index = nombre > 0 ? indexActif % nombre : 0;
  const enInteraction = survol || focusDansCarte;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const actualiser = () => setMouvementReduit(preference.matches);
    actualiser();
    preference.addEventListener("change", actualiser);
    return () => preference.removeEventListener("change", actualiser);
  }, []);

  useEffect(() => {
    if (nombre < 2 || pauseManuelle || enInteraction || mouvementReduit) return;
    const timer = window.setInterval(() => {
      setIndexActif((courant) => indexCarrouselDecale(courant, nombre, 1));
    }, DELAI_ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [nombre, pauseManuelle, enInteraction, mouvementReduit]);

  function deplacer(delta: number) {
    if (nombre > 1) {
      setIndexActif((courant) => indexCarrouselDecale(courant, nombre, delta));
    }
  }

  function quitterInteraction(event: FocusEvent<HTMLElement>) {
    const prochain = event.relatedTarget;
    if (!(prochain instanceof Node) || !event.currentTarget.contains(prochain)) {
      setFocusDansCarte(false);
    }
  }

  if (nombre === 0) {
    return (
      <section className="card derniers-matchs" aria-labelledby={titreId}>
        <h2 className="section-title section-title--sm" id={titreId}>
          Derniers matchs
        </h2>
        <p className="text-note">Aucun match validé pour le moment.</p>
      </section>
    );
  }

  const rotationActive = !pauseManuelle && !enInteraction && !mouvementReduit;

  return (
    <section
      className="card derniers-matchs"
      aria-labelledby={titreId}
      onMouseEnter={() => setSurvol(true)}
      onMouseLeave={() => setSurvol(false)}
      onFocusCapture={() => setFocusDansCarte(true)}
      onBlurCapture={quitterInteraction}
    >
      <div className="card-head-row derniers-matchs-head">
        <div>
            <h2 className="section-title section-title--sm" id={titreId}>
            Derniers matchs
          </h2>
        </div>
        {nombre > 1 && !mouvementReduit && (
          <button
            className="pill pill--sm pill--outline derniers-matchs-fleche"
            type="button"
            aria-label={pauseManuelle ? "Reprendre le défilement" : "Mettre le défilement en pause"}
            title={pauseManuelle ? "Reprendre le défilement" : "Mettre le défilement en pause"}
            aria-pressed={pauseManuelle}
            onClick={() => setPauseManuelle((courant) => !courant)}
          >
            <svg
              aria-hidden="true"
              focusable="false"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="currentColor"
            >
              {pauseManuelle ? (
                <path d="M4 2.5v11l9-5.5z" />
              ) : (
                <path d="M4 3h3v10H4zM9 3h3v10H9z" />
              )}
            </svg>
          </button>
        )}
      </div>

      <div
        className="derniers-matchs-carrousel"
        role="region"
        aria-roledescription="carrousel"
        aria-label="Derniers matchs validés"
        aria-live={rotationActive ? "off" : "polite"}
      >
        <div
          className="derniers-matchs-track"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {matchs.map((match, i) => {
            const actif = i === index;
            return (
              <article
                key={match.id}
                className="dernier-match-slide"
                aria-hidden={!actif}
                style={{ visibility: actif ? "visible" : "hidden" }}
              >
                <div className="dernier-match-score">
                  <span className="score-nowrap">{match.score}</span>
                </div>
                <div className="dernier-match-joueurs">
                  {liensJoueurs ? (
                    <PlayerHoverCard userId={match.vainqueurId}>{match.nomVainqueur}</PlayerHoverCard>
                  ) : (
                    match.nomVainqueur
                  )}
                  {" bat "}
                  {liensJoueurs ? (
                    <PlayerHoverCard userId={match.perdantId}>{match.nomPerdant}</PlayerHoverCard>
                  ) : (
                    match.nomPerdant
                  )}
                  {match.abandon ? " par abandon" : ""}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {nombre > 1 && (
        <div className="derniers-matchs-controles">
          <button
            className="pill pill--sm pill--outline derniers-matchs-fleche"
            type="button"
            aria-label="Match précédent"
            onClick={() => deplacer(-1)}
          >
            ←
          </button>
          <div className="derniers-matchs-points" role="group" aria-label="Choisir un résultat">
            {matchs.map((match, i) => (
              <button
                key={match.id}
                className="derniers-matchs-point"
                type="button"
                aria-label={`Afficher le match ${i + 1} sur ${nombre}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => setIndexActif(i)}
              />
            ))}
          </div>
          <button
            className="pill pill--sm pill--outline derniers-matchs-fleche"
            type="button"
            aria-label="Match suivant"
            onClick={() => deplacer(1)}
          >
            →
          </button>
          <span className="text-note derniers-matchs-compteur">
            {index + 1} / {nombre}
          </span>
        </div>
      )}
      {mouvementReduit && nombre > 1 && (
        <p className="text-note derniers-matchs-reduced">
          Le défilement automatique est désactivé selon vos préférences.
        </p>
      )}
    </section>
  );
}
