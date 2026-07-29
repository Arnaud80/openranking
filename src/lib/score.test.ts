import { describe, expect, it } from "vitest";
import { isScoreValide } from "./score";

describe("isScoreValide", () => {
  it("accepte un score à deux sets (2-0)", () => {
    expect(isScoreValide("6-4 6-3")).toBe(true);
  });

  it("accepte un score à trois sets (2-1, sets partagés)", () => {
    expect(isScoreValide("6-4 3-6 7-5")).toBe(true);
  });

  it("accepte un tie-break entre parenthèses sur un set à 7-6", () => {
    expect(isScoreValide("7-6(4) 6-3")).toBe(true);
  });

  it("accepte tous les scores de set à 6 jeux avec 2 jeux d'écart", () => {
    expect(isScoreValide("6-0 6-1")).toBe(true);
    expect(isScoreValide("6-2 6-3")).toBe(true);
    expect(isScoreValide("6-4 6-4")).toBe(true);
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

  it("refuse plus de 3 sets", () => {
    expect(isScoreValide("6-4 3-6 6-4 3-6")).toBe(false);
  });

  it("refuse un seul set (match non terminé)", () => {
    expect(isScoreValide("6-4")).toBe(false);
  });

  it("refuse un set incomplet", () => {
    expect(isScoreValide("6-4 6")).toBe(false);
  });

  it("refuse un score de set inexistant en tennis (6-5)", () => {
    expect(isScoreValide("6-5 6-3")).toBe(false);
  });

  it("refuse un set à 6-6 sans tie-break décisif", () => {
    expect(isScoreValide("6-6 6-3")).toBe(false);
  });

  it("refuse un set à 8-6", () => {
    expect(isScoreValide("8-6 6-3")).toBe(false);
  });

  it("refuse un tie-break précisé sur un set qui n'en a pas (6-4(3))", () => {
    expect(isScoreValide("6-4(3) 6-3")).toBe(false);
  });

  it("refuse un 7-6 sans le score du tie-break", () => {
    expect(isScoreValide("7-6 6-3")).toBe(false);
  });

  it("refuse un 3e set alors que les 2 premiers sont déjà gagnés (match qui se serait arrêté avant)", () => {
    expect(isScoreValide("6-4 6-3 6-2")).toBe(false);
  });

  it("refuse un score où le vainqueur déclaré n'a gagné aucun set", () => {
    expect(isScoreValide("3-6 4-6")).toBe(false);
  });

  it("refuse un score où le vainqueur déclaré n'a gagné qu'un set sur trois", () => {
    expect(isScoreValide("6-4 3-6 5-7")).toBe(false);
  });
});
