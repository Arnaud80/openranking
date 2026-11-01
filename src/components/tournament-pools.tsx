import { formatElo } from "@/lib/format";
import { ecartSetPoule } from "@/lib/score";
import { PlayerHoverCard } from "@/components/player-hover-card";
import { qualifiePhaseFinale } from "@/lib/tournament-seeding";

export interface PoolParticipant {
  userId: string;
  nom: string;
  elo: number;
  classementFederal: string | null;
  /** Rang final dans la poule (1 = vainqueur), posé par
   * cloturer_poule_si_terminee quand tous les matchs de la poule sont
   * terminés — null tant que la poule est en cours (cf. migration 020). */
  classementPoule: number | null;
}

export interface PoolData {
  id: string;
  nom: string;
  participants: PoolParticipant[];
}

export interface PoolMatch {
  id: string;
  poolId: string | null;
  joueur1Id: string;
  joueur2Id: string;
  statut: string;
  vainqueurId: string | null;
  /** Score stocké (ordre joueur1/joueur2), pour afficher les différences de
   * sets/jeux — cf. diffsSetsJeux. */
  scorePropose: string | null;
}

/** Médaille du podium, ou le rang en clair au-delà. */
function rangPoule(classement: number): string {
  return classement === 1 ? "🥇" : classement === 2 ? "🥈" : classement === 3 ? "🥉" : `${classement}.`;
}

/** Différences de sets et de jeux d'un joueur sur ses matchs validés de la
 * poule — mêmes règles de lecture que cloturer_poule_si_terminee côté SQL :
 * score stocké dans l'ordre joueur1/joueur2, token illisible ignoré. Un super
 * tie-break (gagnant ≥ 10) compte 1 set et 1 jeu (`ecartSetPoule`). Purement
 * informatif (colonnes ±S/±J) : le classement officiel d'une poule terminée
 * reste celui persisté par la RPC, jamais recalculé ici. */
function diffsSetsJeux(joues: PoolMatch[], userId: string): { sets: number; jeux: number } {
  let sets = 0;
  let jeux = 0;
  for (const m of joues) {
    const estJoueur1 = m.joueur1Id === userId;
    for (const token of (m.scorePropose ?? "").split(/\s+/)) {
      const paire = token.match(/^(\d+)-(\d+)/);
      if (!paire) continue;
      const pour = Number(estJoueur1 ? paire[1] : paire[2]);
      const contre = Number(estJoueur1 ? paire[2] : paire[1]);
      const ecart = ecartSetPoule(pour, contre);
      sets += ecart.sets;
      jeux += ecart.jeux;
    }
  }
  return { sets, jeux };
}

/** "+6" / "0" / "-2" — signe explicite pour une différence. */
function signe(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

/** Tant que la poule est en cours, classement provisoire calculé à la lecture
 * (victoires/défaites puis différences de sets/jeux sur les matchs validés),
 * sur le même principe que le classement ELO général : rien n'est stocké.
 * Une fois tous les matchs de la poule terminés, le classement OFFICIEL
 * persisté par la RPC cloturer_poule_si_terminee (classementPoule, départage
 * victoires → confrontation directe → sets → jeux, cf. migration 020) fait
 * foi : la poule est marquée « Terminée » et son vainqueur mis en avant. Les
 * colonnes ±S/±J rendent le départage lisible dans les deux cas. */
export function TournamentPools({
  pools,
  matches,
  phaseFinale = false,
}: {
  pools: PoolData[];
  matches: PoolMatch[];
  /** Quand le tournoi a une phase finale, badge sur les qualifiés d'une poule terminée. */
  phaseFinale?: boolean;
}) {
  if (pools.length === 0) return null;

  return (
    <div className="pools-grid">
      {pools.map((pool) => {
        const terminee =
          pool.participants.length > 0 && pool.participants.every((p) => p.classementPoule !== null);
        const qualifies = new Set(
          phaseFinale && terminee
            ? qualifiePhaseFinale(
                pool.participants
                  .filter((p) => p.classementPoule != null)
                  .map((p) => ({ userId: p.userId, poolId: pool.id, rang: p.classementPoule as number }))
              ).map((j) => j.userId)
            : []
        );
        const matchsPoule = matches.filter((m) => m.poolId === pool.id);
        const standings = pool.participants
          .map((p) => {
            const joues = matchsPoule.filter(
              (m) =>
                (m.joueur1Id === p.userId || m.joueur2Id === p.userId) &&
                (m.statut === "valide" || m.statut === "valide_auto")
            );
            const victoires = joues.filter((m) => m.vainqueurId === p.userId).length;
            const diffs = diffsSetsJeux(joues, p.userId);
            return { ...p, victoires, defaites: joues.length - victoires, diffs };
          })
          .sort((a, b) =>
            terminee
              ? (a.classementPoule ?? 0) - (b.classementPoule ?? 0)
              : b.victoires - a.victoires ||
                a.defaites - b.defaites ||
                b.diffs.sets - a.diffs.sets ||
                b.diffs.jeux - a.diffs.jeux
          );

        return (
          <div key={pool.id} className="card pool-card">
            <div className="pool-title">
              {pool.nom}
              {terminee && <span className="badge badge--soft">Terminée</span>}
            </div>
            {terminee && (
              <p className="text-note" style={{ margin: "4px 0 0" }}>
                Tous les matchs ont été joués — classement final :
              </p>
            )}
            <div className="pool-standings">
              <div className="pool-standings-row pool-standings-row--head">
                <span>Joueur</span>
                <span className="ta-r" title="Victoires">
                  V
                </span>
                <span className="ta-r" title="Défaites">
                  D
                </span>
                <span className="ta-r" title="Différence de sets (départage)">
                  ±S
                </span>
                <span className="ta-r" title="Différence de jeux (départage)">
                  ±J
                </span>
              </div>
              {standings.map((p) => (
                <div
                  key={p.userId}
                  className={`pool-standings-row${
                    terminee && p.classementPoule === 1 ? " pool-standings-row--winner" : ""
                  }`}
                >
                  <span>
                    {terminee && p.classementPoule !== null && <>{rangPoule(p.classementPoule)} </>}
                    <PlayerHoverCard userId={p.userId}>{p.nom}</PlayerHoverCard>
                    {qualifies.has(p.userId) && (
                      <span className="badge badge--soft" style={{ marginLeft: 8 }}>
                        Qualifié
                      </span>
                    )}
                    <span
                      className="text-note"
                      title={p.classementFederal ? `Classement fédéral : ${p.classementFederal}` : undefined}
                    >
                      {" "}
                      · ELO {formatElo(p.elo)}
                    </span>
                  </span>
                  <span className="ta-r">{p.victoires}</span>
                  <span className="ta-r">{p.defaites}</span>
                  <span className="ta-r" title="Différence de sets (départage)">
                    {signe(p.diffs.sets)}
                  </span>
                  <span className="ta-r" title="Différence de jeux (départage)">
                    {signe(p.diffs.jeux)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
