import { describe, expect, it } from "vitest";
import { computeNewRatings, deltaDepuisHistorique, derniersPointsParProfil, expectedScore, kFactorFor } from "./elo";

describe("expectedScore", () => {
  it("retourne 0.5 pour deux joueurs de même niveau", () => {
    expect(expectedScore(1200, 1200)).toBeCloseTo(0.5, 5);
  });

  it("favorise le joueur avec le rating le plus élevé", () => {
    expect(expectedScore(1400, 1200)).toBeGreaterThan(0.5);
  });
});

describe("kFactorFor", () => {
  it("utilise un K élevé pour un nouveau joueur", () => {
    expect(kFactorFor(0)).toBe(32);
    expect(kFactorFor(19)).toBe(32);
  });

  it("utilise un K réduit après 20 matchs", () => {
    expect(kFactorFor(20)).toBe(16);
  });
});

describe("computeNewRatings", () => {
  it("augmente le rating du vainqueur et diminue celui du perdant, à niveau égal", () => {
    const result = computeNewRatings(1200, 1200, 1, 25, 25);
    expect(result.newRatingA).toBeGreaterThan(1200);
    expect(result.newRatingB).toBeLessThan(1200);
    // Somme des deltas quasi nulle (à l'arrondi près)
    expect(result.deltaA + result.deltaB).toBeCloseTo(0, 0);
  });

  it("pénalise peu un favori qui gagne contre un joueur plus faible", () => {
    const result = computeNewRatings(1600, 1200, 1, 25, 25);
    expect(result.deltaA).toBeLessThan(10);
  });

  it("récompense fortement un outsider qui gagne", () => {
    // K=32 (nouveaux joueurs, <20 matchs) pour permettre un delta significatif
    const result = computeNewRatings(1200, 1600, 1, 5, 5);
    expect(result.deltaA).toBeGreaterThan(20);
  });

  it("laisse le rating quasi inchangé en cas de match nul entre joueurs de même niveau", () => {
    const result = computeNewRatings(1200, 1200, 0.5, 25, 25);
    expect(result.deltaA).toBe(0);
    expect(result.deltaB).toBe(0);
  });

  it("rapproche les ratings en cas de match nul entre joueurs de niveaux différents", () => {
    const result = computeNewRatings(1600, 1200, 0.5, 25, 25);
    expect(result.deltaA).toBeLessThan(0);
    expect(result.deltaB).toBeGreaterThan(0);
  });
});

describe("deltaDepuisHistorique", () => {
  it("reste vide sans point, ou avec un seul point sans cote d'avant", () => {
    expect(deltaDepuisHistorique([])).toBeNull();
    expect(deltaDepuisHistorique([{ elo: 1086 }])).toBeNull();
    expect(deltaDepuisHistorique([{ elo: 1086, eloAvant: null }])).toBeNull();
  });

  it("affiche l'écart du premier match quand la cote d'avant est connue", () => {
    expect(deltaDepuisHistorique([{ elo: 1086, eloAvant: 1100 }])).toBe(-14);
    expect(deltaDepuisHistorique([{ elo: 1164, eloAvant: 1150 }])).toBe(14);
  });

  it("préfère la cote d'avant du dernier match à l'écart avec le point précédent", () => {
    expect(
      deltaDepuisHistorique([
        { elo: 1100, eloAvant: 1050 },
        { elo: 1116, eloAvant: 1100 },
      ])
    ).toBe(16);
  });

  it("retombe sur les deux derniers points si la cote d'avant manque", () => {
    expect(deltaDepuisHistorique([{ elo: 1100 }, { elo: 1116 }])).toBe(16);
  });
});

describe("derniersPointsParProfil", () => {
  it("garde les derniers points de chaque profil, dans l'ordre", () => {
    const points = [
      { sportProfileId: "a", elo: 1 },
      { sportProfileId: "a", elo: 2 },
      { sportProfileId: "a", elo: 3 },
      { sportProfileId: "b", elo: 10 },
    ];
    expect(derniersPointsParProfil(points, 2)).toEqual([
      { sportProfileId: "a", elo: 2 },
      { sportProfileId: "a", elo: 3 },
      { sportProfileId: "b", elo: 10 },
    ]);
    expect(deltaDepuisHistorique(derniersPointsParProfil(points, 2).filter((p) => p.sportProfileId === "a"))).toBe(1);
  });
});
