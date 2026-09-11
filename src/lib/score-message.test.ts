import { describe, expect, it } from "vitest";
import { MESSAGE_SCORE_MAX, normaliserMessageScore } from "./score-message";

describe("normaliserMessageScore", () => {
  it("renvoie null quand aucun message n'est fourni", () => {
    expect(normaliserMessageScore(undefined)).toBeNull();
    expect(normaliserMessageScore(null)).toBeNull();
    expect(normaliserMessageScore("")).toBeNull();
  });

  it("traite un message composé uniquement d'espaces comme absent", () => {
    expect(normaliserMessageScore("   \n  ")).toBeNull();
  });

  it("retire les espaces de début et de fin", () => {
    expect(normaliserMessageScore("  Bien joué !  ")).toBe("Bien joué !");
  });

  it("accepte un message à la limite exacte", () => {
    const limite = "a".repeat(MESSAGE_SCORE_MAX);
    expect(normaliserMessageScore(limite)).toBe(limite);
  });

  it("refuse un message plus long que la limite", () => {
    expect(() => normaliserMessageScore("a".repeat(MESSAGE_SCORE_MAX + 1))).toThrow(/300 caractères/);
  });
});
