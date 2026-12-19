import { describe, expect, it } from "vitest";
import { indexCarrouselBornee, MAX_DERNIERS_MATCHS } from "./carousel";

describe("indexCarrouselBornee", () => {
  it("ne permet pas de revenir avant le premier résultat", () => {
    expect(indexCarrouselBornee(0, 5, -1)).toBe(0);
  });

  it("ne permet pas d’aller après le dernier résultat", () => {
    expect(indexCarrouselBornee(4, 5, 1)).toBe(4);
  });

  it("déplace l’index dans les limites", () => {
    expect(indexCarrouselBornee(2, 5, 1)).toBe(3);
    expect(indexCarrouselBornee(2, 5, -1)).toBe(1);
  });

  it("reste à zéro lorsqu’il n’y a aucun résultat", () => {
    expect(indexCarrouselBornee(0, 0, 1)).toBe(0);
  });

  it("limite l’historique à cinq matchs", () => {
    expect(MAX_DERNIERS_MATCHS).toBe(5);
  });
});
