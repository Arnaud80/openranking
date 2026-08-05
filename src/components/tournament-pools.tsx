import { formatElo } from "@/lib/format";
import { PlayerHoverCard } from "@/components/player-hover-card";

export interface PoolParticipant {
  userId: string;
  nom: string;
  elo: number;
  classementFederal: string | null;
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
}

/** Classement de poule calculé à la lecture (victoires/défaites sur les
 * matchs validés), sur le même principe que le classement ELO général : rien
 * n'est stocké, tout est recalculé à partir de matches. */
export function TournamentPools({ pools, matches }: { pools: PoolData[]; matches: PoolMatch[] }) {
  if (pools.length === 0) return null;

  return (
    <div className="pools-grid">
      {pools.map((pool) => {
        const matchsPoule = matches.filter((m) => m.poolId === pool.id);
        const standings = pool.participants
          .map((p) => {
            const joues = matchsPoule.filter(
              (m) =>
                (m.joueur1Id === p.userId || m.joueur2Id === p.userId) &&
                (m.statut === "valide" || m.statut === "valide_auto")
            );
            const victoires = joues.filter((m) => m.vainqueurId === p.userId).length;
            return { ...p, victoires, defaites: joues.length - victoires };
          })
          .sort((a, b) => b.victoires - a.victoires || a.defaites - b.defaites);

        return (
          <div key={pool.id} className="card pool-card">
            <div className="pool-title">{pool.nom}</div>
            <div className="pool-standings">
              <div className="pool-standings-row pool-standings-row--head">
                <span>Joueur</span>
                <span className="ta-r">V</span>
                <span className="ta-r">D</span>
              </div>
              {standings.map((p) => (
                <div key={p.userId} className="pool-standings-row">
                  <span>
                    <PlayerHoverCard userId={p.userId}>{p.nom}</PlayerHoverCard>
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
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
