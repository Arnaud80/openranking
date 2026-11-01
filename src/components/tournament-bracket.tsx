import { formatElo } from "@/lib/format";
import { PlayerHoverCard } from "@/components/player-hover-card";

export interface BracketEntry {
  userId: string;
  nom: string;
  elo: number;
  classementFederal: string | null;
  bracketPosition: number;
  teteDeSerie: boolean;
}

export interface BracketMatchData {
  id: string;
  round: number;
  bracketPosition: number;
  joueur1Id: string;
  joueur2Id: string;
  joueur1Nom: string;
  joueur2Nom: string;
  statut: string;
  vainqueurId: string | null;
  scorePropose: string | null;
  /** 3e set joué en super tie-break alors que le tournoi est en sets classiques. */
  superTieBreakTiers?: boolean;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

function roundLabel(round: number, totalRounds: number): string {
  if (round === totalRounds) return "Finale";
  if (round === totalRounds - 1) return "Demi-finales";
  if (round === totalRounds - 2) return "Quarts de finale";
  return `Tour ${round}`;
}

function EloBadge({ elo, classementFederal }: { elo: number; classementFederal: string | null }) {
  return (
    <span
      className="bracket-elo"
      title={classementFederal ? `Classement fédéral : ${classementFederal}` : undefined}
    >
      ELO {formatElo(elo)}
    </span>
  );
}

/**
 * Tableau à élimination directe : une colonne par tour, une case par match.
 * Le tableau complet (dimension = puissance de 2 la plus proche de
 * l'effectif) est toujours affiché dès le 1er tour, y compris les tours pas
 * encore joués ("à déterminer") — les cases se remplissent au fil de l'eau
 * à mesure qu'advance_tournament_bracket crée les matchs suivants. Pas de
 * lignes de connexion SVG en V1, la mise en page en colonnes espacées suffit
 * à donner la forme du tableau.
 */
export function TournamentBracket({ entries, matches }: { entries: BracketEntry[]; matches: BracketMatchData[] }) {
  const n = entries.length;
  if (n === 0) return null;

  const dimension = nextPowerOfTwo(n);
  const totalRounds = Math.round(Math.log2(dimension));
  const infoParUserId = new Map(entries.map((e) => [e.userId, e]));

  return (
    <div className="bracket-scroll">
      <div className="bracket-grid">
        {Array.from({ length: totalRounds }, (_, i) => i + 1).map((round) => {
          const nbSlots = dimension / 2 ** round;
          return (
            <div key={round} className="bracket-round">
              <div className="bracket-round-title">{roundLabel(round, totalRounds)}</div>
              {Array.from({ length: nbSlots }, (_, slot) => {
                const match = matches.find((m) => m.round === round && m.bracketPosition === slot);

                if (match) {
                  const joue = match.statut === "valide" || match.statut === "valide_auto";
                  const infoJ1 = infoParUserId.get(match.joueur1Id);
                  const infoJ2 = infoParUserId.get(match.joueur2Id);
                  return (
                    <div key={slot} className="card card--soft bracket-match">
                      <div className="bracket-player-row">
                        <div
                          className={`bracket-player${
                            match.vainqueurId === match.joueur1Id ? " bracket-player--winner" : ""
                          }`}
                        >
                          <PlayerHoverCard userId={match.joueur1Id}>{match.joueur1Nom}</PlayerHoverCard>
                        </div>
                        {infoJ1 && <EloBadge elo={infoJ1.elo} classementFederal={infoJ1.classementFederal} />}
                      </div>
                      <div className="bracket-player-row">
                        <div
                          className={`bracket-player${
                            match.vainqueurId === match.joueur2Id ? " bracket-player--winner" : ""
                          }`}
                        >
                          <PlayerHoverCard userId={match.joueur2Id}>{match.joueur2Nom}</PlayerHoverCard>
                        </div>
                        {infoJ2 && <EloBadge elo={infoJ2.elo} classementFederal={infoJ2.classementFederal} />}
                      </div>
                      <div className="bracket-score">
                        {joue ? <span className="score-nowrap">{match.scorePropose ?? "—"}</span> : "à jouer"}
                        {joue && match.superTieBreakTiers ? " · 3e set en super tie-break" : ""}
                      </div>
                    </div>
                  );
                }

                if (round === 1) {
                  const bye = entries.find((e) => Math.floor(e.bracketPosition / 2) === slot);
                  if (bye) {
                    return (
                      <div key={slot} className="card bracket-match bracket-match--bye">
                        <div className="bracket-player-row">
                          <div className="bracket-player">
                            <PlayerHoverCard userId={bye.userId}>{bye.nom}</PlayerHoverCard>
                            {bye.teteDeSerie && <span className="badge badge--soft bracket-ts">TS</span>}
                          </div>
                          <EloBadge elo={bye.elo} classementFederal={bye.classementFederal} />
                        </div>
                        <div className="bracket-score">Exempt</div>
                      </div>
                    );
                  }
                }

                return (
                  <div key={slot} className="card bracket-match bracket-match--tbd">
                    <div className="bracket-score">À déterminer</div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
