"use client";

import { Fragment, useId, useState } from "react";
import { indexCarrouselBornee, MAX_DERNIERS_MATCHS } from "@/lib/carousel";
import { PlayerHoverCard } from "@/components/player-hover-card";

export type DernierMatchPublic = {
  id: string;
  score: string;
  dateLabel: string | null;
  vainqueurId: string;
  perdantId: string;
  nomVainqueur: string;
  nomPerdant: string;
  abandon: boolean;
};

/** Coupe le score entre les sets, jamais au milieu d’un set. */
function ScoreSets({ score }: { score: string }) {
  const sets = score.split(/\s+/).filter(Boolean);
  return (
    <>
      {sets.map((set, i) => (
        <Fragment key={`${set}-${i}`}>
          <span className="score-nowrap">{set}</span>
          {i < sets.length - 1 ? " " : null}
        </Fragment>
      ))}
    </>
  );
}

/** Au maximum cinq derniers résultats validés, avec navigation manuelle bornée. */
export function DerniersMatchsCarousel({
  matchs,
  liensJoueurs = true,
  compact = false,
}: {
  matchs: DernierMatchPublic[];
  /** Désactivé pour l'exemple statique de /system-design. */
  liensJoueurs?: boolean;
  /** Variante tuile pour la grille de statistiques de l'accueil. */
  compact?: boolean;
}) {
  const [indexActif, setIndexActif] = useState(0);
  const titreId = useId();
  const matchsAffiches = matchs.slice(0, MAX_DERNIERS_MATCHS);
  const nombre = matchsAffiches.length;
  const index = indexCarrouselBornee(indexActif, nombre, 0);
  const classeRacine = compact
    ? `stat-tile derniers-matchs derniers-matchs--compacte${nombre > 0 ? " derniers-matchs--compacte-avec-matchs" : ""}`
    : "card derniers-matchs";

  function deplacer(delta: number) {
    setIndexActif((courant) => indexCarrouselBornee(courant, nombre, delta));
  }

  if (nombre === 0) {
    return (
      <section
        className={classeRacine}
        aria-label={compact ? "Derniers matchs validés" : undefined}
        aria-labelledby={compact ? undefined : titreId}
      >
        {compact ? (
          <>
            <div className="stat-value">—</div>
            <p className="text-note">Aucun match validé pour le moment.</p>
          </>
        ) : (
          <>
            <h2 className="section-title section-title--sm" id={titreId}>
              Derniers matchs
            </h2>
            <p className="text-note">Aucun match validé pour le moment.</p>
          </>
        )}
      </section>
    );
  }

  const boutonPrecedent = index > 0 ? (
    <button
      className="pill pill--sm pill--outline derniers-matchs-fleche derniers-matchs-precedent"
      type="button"
      aria-label="Match précédent"
      onClick={() => deplacer(-1)}
    >
      {compact ? "→" : "←"}
    </button>
  ) : null;
  const boutonSuivant = index < nombre - 1 ? (
    <button
      className="pill pill--sm pill--outline derniers-matchs-fleche derniers-matchs-suivant"
      type="button"
      aria-label="Match suivant"
      onClick={() => deplacer(1)}
    >
      {compact ? "←" : "→"}
    </button>
  ) : null;

  return (
    <section
        className={classeRacine}
        aria-label={compact ? "Derniers matchs validés" : undefined}
        aria-labelledby={compact ? undefined : titreId}
      >
      {!compact && (
        <div className="card-head-row derniers-matchs-head">
          <div>
            <h2 className="section-title section-title--sm" id={titreId}>
              Derniers matchs
            </h2>
          </div>
        </div>
      )}

      <div
        className="derniers-matchs-carrousel"
        role="region"
        aria-roledescription="carrousel"
        aria-label="Derniers matchs validés"
        aria-live="polite"
      >
        <div
          className="derniers-matchs-track"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {matchsAffiches.map((match, i) => {
            const actif = i === index;
            return (
              <article
                key={match.id}
                className="dernier-match-slide"
                aria-hidden={!actif}
                style={{ visibility: actif ? "visible" : "hidden" }}
              >
                <div className="dernier-match-score">
                  <ScoreSets score={match.score} />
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
                {match.dateLabel && <div className="dernier-match-date">{match.dateLabel}</div>}
              </article>
            );
          })}
        </div>
      </div>

      {nombre > 1 && (
        <div className="derniers-matchs-controles">
          {compact ? boutonSuivant : boutonPrecedent}
          {!compact && (
            <div className="derniers-matchs-points" role="group" aria-label="Choisir un résultat">
              {matchsAffiches.map((match, i) => (
                <button
                  key={match.id}
                  className="derniers-matchs-point"
                  type="button"
                  aria-label={`Afficher le match ${i + 1}`}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => setIndexActif(i)}
                />
              ))}
            </div>
          )}
          {compact ? boutonPrecedent : boutonSuivant}
        </div>
      )}

    </section>
  );
}
