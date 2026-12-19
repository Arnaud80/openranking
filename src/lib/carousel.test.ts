import { describe, expect, it } from "vitest";
import { indexCarrouselDecale } from "./carousel";

describe("indexCarrouselDecale", () => {
  it("boucle vers le premier résultat après le dernier", () => {
    expect(indexCarrouselDecale(2, 3, 1)).toBe(0);
  });

  it("boucle vers le dernier résultat avant le premier", () => {
    expect(indexCarrouselDecale(0, 3, -1)).toBe(2);
  });

  it("reste à zéro lorsqu’il n’y a aucun résultat", () => {
    expect(indexCarrouselDecale(0, 0, 1)).toBe(0);
  });
});
