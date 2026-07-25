import { describe, expect, it } from "vitest";
import { isScoreValide } from "./score";

describe("isScoreValide", () => {
  it("accepte un score à deux sets", () => {
    expect(isScoreValide("6-4 6-3")).toBe(true);
  });

  it("accepte un score à trois sets", () => {
    expect(isScoreValide("6-4 3-6 7-5")).toBe(true);
  });

  it("accepte un tie-break entre parenthèses", () => {
    expect(isScoreValide("7-6(4) 6-3")).toBe(true);
  });

  it("tolère les espaces superflus autour du score", () => {
    expect(isScoreValide("  6-4 6-3  ")).toBe(true);
  });

  it("refuse une chaîne vide", () => {
    expect(isScoreValide("")).toBe(false);
  });

  it("refuse un format libre non numérique", () => {
    expect(isScoreValide("j'ai gagné facile")).toBe(false);
  });

  it("refuse un séparateur de set incorrect", () => {
    expect(isScoreValide("6/4 6/3")).toBe(false);
  });

  it("refuse plus de 5 sets", () => {
    expect(isScoreValide("6-4 6-4 6-4 6-4 6-4 6-4")).toBe(false);
  });

  it("refuse un set incomplet", () => {
    expect(isScoreValide("6-4 6")).toBe(false);
  });
});
