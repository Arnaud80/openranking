import { describe, expect, it } from "vitest";
import {
  qualifiePhaseFinale,
  seedBracket,
  seedPools,
  tiragePhaseFinale,
  type QualifiePhaseFinale,
  type SeedablePlayer,
} from "./tournament-seeding";

function players(n: number): SeedablePlayer[] {
  return Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, elo: 1000 + (n - i) * 10 }));
}

describe("seedPools", () => {
  it("refuse une taille de poule hors de la plage 3-5", () => {
    expect(() => seedPools(players(6), 2)).toThrow();
    expect(() => seedPools(players(6), 6)).toThrow();
  });

  it("refuse s'il n'y a pas assez de joueurs pour une poule", () => {
    expect(() => seedPools(players(2), 4)).toThrow();
  });

  it("répartit tous les joueurs, sans doublon, en poules de taille cohérente", () => {
    const pools = seedPools(players(13), 4);
    const tous = pools.flatMap((p) => p.participants.map((x) => x.userId));
    expect(tous.length).toBe(13);
    expect(new Set(tous).size).toBe(13);
    expect(pools.length).toBe(Math.ceil(13 / 4));
    for (const pool of pools) {
      expect(pool.participants.length).toBeGreaterThanOrEqual(3);
      expect(pool.participants.length).toBeLessThanOrEqual(4);
    }
  });

  it("équilibre le niveau moyen des poules (snake draft)", () => {
    // 8 joueurs, poules de 4 : le meilleur et le moins bon de chaque poule
    // doivent être répartis plutôt qu'accumulés dans une seule poule.
    const pools = seedPools(players(8), 4);
    expect(pools.length).toBe(2);
    const eloMoyen = pools.map(
      (p) => p.participants.reduce((sum, x) => sum + x.elo, 0) / p.participants.length
    );
    expect(Math.abs(eloMoyen[0] - eloMoyen[1])).toBeLessThan(30);
  });
});

describe("seedBracket", () => {
  it("refuse avec moins de 2 joueurs", () => {
    expect(() => seedBracket(players(1))).toThrow();
  });

  it("place tous les joueurs exactement une fois pour un effectif = puissance de 2", () => {
    const { entries } = seedBracket(players(8));
    expect(entries.length).toBe(8);
    expect(new Set(entries.map((e) => e.userId)).size).toBe(8);
    expect(new Set(entries.map((e) => e.bracketPosition)).size).toBe(8);
  });

  it("génère exactement effectif/2 matchs de 1er tour pour une puissance de 2 (aucun exempt)", () => {
    const { matches } = seedBracket(players(8));
    const round1 = matches.filter((m) => m.round === 1);
    expect(round1.length).toBe(4);
  });

  it("calcule le bon nombre d'exempts pour un effectif hors puissance de 2", () => {
    // effectif 5 -> dimension 8 -> 3 exempts -> 1 seul match de 1er tour (2 joueurs de prétour)
    const { matches } = seedBracket(players(5));
    const round1 = matches.filter((m) => m.round === 1);
    expect(round1.length).toBe(1);
  });

  it("les têtes de série (exemptes) sont les mieux classées", () => {
    const p = players(5); // u0 = elo le plus haut
    const { entries } = seedBracket(p);
    const seeds = entries.filter((e) => e.teteDeSerie).map((e) => e.userId);
    expect(seeds.sort()).toEqual(["u0", "u1", "u2"].sort());
  });

  it("n'affecte jamais deux joueurs à la même position de tableau", () => {
    const { entries } = seedBracket(players(11));
    const positions = entries.map((e) => e.bracketPosition);
    expect(new Set(positions).size).toBe(positions.length);
  });

  it("ne génère jamais un match avec le même joueur des deux côtés", () => {
    const { matches } = seedBracket(players(11));
    for (const m of matches) {
      expect(m.joueur1UserId).not.toBe(m.joueur2UserId);
    }
  });

  it("reste cohérent sur une large plage d'effectifs (pas de crash, entrées complètes)", () => {
    for (let n = 2; n <= 20; n++) {
      const { entries } = seedBracket(players(n));
      expect(entries.length).toBe(n);
      expect(new Set(entries.map((e) => e.userId)).size).toBe(n);
    }
  });
});

function qualifie(poolId: string, rang: number, elo: number): QualifiePhaseFinale {
  return { userId: `${poolId}${rang}`, poolId, rang, elo };
}

function moitie(position: number, dimension: number): number {
  return position < dimension / 2 ? 0 : 1;
}

describe("qualifiePhaseFinale", () => {
  it("n'envoie que le 1er d'une poule de 3 joueurs ou moins", () => {
    const poule3 = [1, 2, 3].map((rang) => qualifie("A", rang, 2000 - rang));
    expect(qualifiePhaseFinale(poule3).map((j) => j.rang)).toEqual([1]);

    const poule2 = [1, 2].map((rang) => qualifie("B", rang, 2000 - rang));
    expect(qualifiePhaseFinale(poule2).map((j) => j.userId)).toEqual(["B1"]);
  });

  it("envoie les 2 premiers d'une poule de 4 ou 5", () => {
    for (const effectif of [4, 5]) {
      const joueurs = Array.from({ length: effectif }, (_, i) => qualifie("A", i + 1, 2000 - i));
      expect(qualifiePhaseFinale(joueurs).map((j) => j.rang).sort()).toEqual([1, 2]);
    }
  });
});

describe("tiragePhaseFinale", () => {
  it("ne fait pas de tableau avec un seul qualifié", () => {
    expect(tiragePhaseFinale([qualifie("A", 1, 1800)])).toBeNull();
  });

  it("oppose un 1er à un 2e et sépare les poules pour 4 poules de 4", () => {
    const qualifies: QualifiePhaseFinale[] = [];
    for (const [pool, elo1] of [
      ["A", 2000],
      ["B", 1900],
      ["C", 1800],
      ["D", 1700],
    ] as const) {
      qualifies.push(qualifie(pool, 1, elo1));
      qualifies.push(qualifie(pool, 2, elo1 - 400));
    }
    const tirage = tiragePhaseFinale(qualifies);
    expect(tirage).not.toBeNull();
    const tour1 = tirage!.matches.filter((m) => m.round === 1);
    expect(tour1).toHaveLength(4);
    const parId = new Map(qualifies.map((q) => [q.userId, q]));
    for (const match of tour1) {
      const a = parId.get(match.joueur1UserId)!;
      const b = parId.get(match.joueur2UserId)!;
      expect(new Set([a.rang, b.rang])).toEqual(new Set([1, 2]));
      expect(a.poolId).not.toBe(b.poolId);
    }
    for (const pool of ["A", "B", "C", "D"]) {
      const positions = tirage!.entries.filter((e) => e.userId.startsWith(pool)).map((e) => e.bracketPosition);
      expect(moitie(positions[0], 8)).not.toBe(moitie(positions[1], 8));
    }
  });

  it("réduit une poule de 5 à une finale entre ses deux qualifiés", () => {
    const tirage = tiragePhaseFinale([qualifie("A", 1, 1800), qualifie("A", 2, 1700)]);
    expect(tirage!.matches).toEqual([
      expect.objectContaining({
        round: 1,
        joueur1UserId: "A1",
        joueur2UserId: "A2",
      }),
    ]);
  });

  it("donne l'exempt à un 1er et sépare la poule quand 3 joueurs sont qualifiés", () => {
    const qualifies = [qualifie("A", 1, 1500), qualifie("A", 2, 1400), qualifie("B", 1, 2000)];
    const tirage = tiragePhaseFinale(qualifies)!;
    const enJeu = new Set(
      tirage.matches.filter((m) => m.round === 1).flatMap((m) => [m.joueur1UserId, m.joueur2UserId])
    );
    const exempts = tirage.entries.filter((e) => !enJeu.has(e.userId));
    expect(exempts).toHaveLength(1);
    expect(exempts[0].teteDeSerie).toBe(true);
    expect(qualifies.find((q) => q.userId === exempts[0].userId)?.rang).toBe(1);
    const posA1 = tirage.entries.find((e) => e.userId === "A1")!.bracketPosition;
    const posA2 = tirage.entries.find((e) => e.userId === "A2")!.bracketPosition;
    expect(moitie(posA1, 4)).not.toBe(moitie(posA2, 4));
  });

  it("fait jouer la finale entre les 1ers de deux poules de 3", () => {
    const tirage = tiragePhaseFinale([qualifie("A", 1, 1800), qualifie("B", 1, 1700)])!;
    expect(tirage.matches).toHaveLength(1);
    expect(new Set([tirage.matches[0].joueur1UserId, tirage.matches[0].joueur2UserId])).toEqual(
      new Set(["A1", "B1"])
    );
  });
});
