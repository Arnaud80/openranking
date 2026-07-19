import { describe, expect, it } from "vitest";
import { seedBracket, seedPools, type SeedablePlayer } from "./tournament-seeding";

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
