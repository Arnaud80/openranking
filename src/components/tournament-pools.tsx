import { formatElo } from "@/lib/format";
import { PlayerHoverCard } from "@/components/player-hover-card";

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
}

/** Médaille du podium, ou le rang en clair au-delà. */
function rangPoule(classement: number): string {
  return classement === 1 ? "🥇" : classement === 2 ? "🥈" : classement === 3 ? "🥉" : `${classement}.`;
}

/** Tant que la poule est en cours, classement provisoire calculé à la lecture
 * (victoires/défaites sur les matchs validés), sur le même principe que le
 * classement ELO général : rien n'est stocké. Une fois tous les matchs de la
 * poule terminés, le classement OFFICIEL persisté par la RPC
 * cloturer_poule_si_terminee (classementPoule, départage victoires →
 * confrontation directe → sets → jeux, cf. migration 020) fait foi : la
 * poule est marquée « Terminée » et son vainqueur mis en avant. */
export function TournamentPools({ pools, matches }: { pools: PoolData[]; matches: PoolMatch[] }) {
  if (pools.length === 0) return null;

  return (
    <div className="pools-grid">
      {pools.map((pool) => {
        const terminee =
          pool.participants.length > 0 && pool.participants.every((p) => p.classementPoule !== null);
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
          .sort((a, b) =>
            terminee
              ? (a.classementPoule ?? 0) - (b.classementPoule ?? 0)
              : b.victoires - a.victoires || a.defaites - b.defaites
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
                <span className="ta-r">V</span>
                <span className="ta-r">D</span>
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
