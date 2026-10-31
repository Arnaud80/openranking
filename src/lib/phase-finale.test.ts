import { describe, expect, it } from "vitest";
import { phaseFinaleModifiable, type MatchPhaseFinale } from "./phase-finale";

function match(
  poolId: string | null,
  statut: string,
  round: number | null = null
): MatchPhaseFinale {
  return { poolId, statut, round };
}

describe("phaseFinaleModifiable", () => {
  it("reste ouverte tant qu'aucune poule n'existe", () => {
    expect(phaseFinaleModifiable([], [])).toBe(true);
  });

  it("reste ouverte si une poule n'a pas encore de match", () => {
    expect(phaseFinaleModifiable([{ id: "p1" }], [])).toBe(true);
  });

  it("reste ouverte tant qu'une poule a un match en cours", () => {
    expect(
      phaseFinaleModifiable(
        [{ id: "p1" }, { id: "p2" }],
        [match("p1", "valide"), match("p1", "valide_auto"), match("p2", "en_attente")]
      )
    ).toBe(true);
  });

  it("reste ouverte si un match est en litige", () => {
    expect(phaseFinaleModifiable([{ id: "p1" }], [match("p1", "litige")])).toBe(true);
  });

  it("se ferme quand chaque poule n'a plus que des matchs terminés", () => {
    expect(
      phaseFinaleModifiable([{ id: "p1" }], [match("p1", "valide"), match("p1", "annule")])
    ).toBe(false);
  });

  it("se ferme si tous les matchs d'une poule sont annulés", () => {
    expect(phaseFinaleModifiable([{ id: "p1" }], [match("p1", "annule")])).toBe(false);
  });

  it("se ferme dès qu'un match de tableau existe", () => {
    expect(
      phaseFinaleModifiable(
        [{ id: "p1" }],
        [match("p1", "en_attente"), match(null, "en_attente", 1)]
      )
    ).toBe(false);
  });
});
