import { describe, expect, it } from "vitest";
import { MESSAGE_DEFI_MAX, normaliserMessageDefi } from "./challenge-message";

describe("normaliserMessageDefi", () => {
  it("renvoie null quand aucun message n'est fourni", () => {
    expect(normaliserMessageDefi(undefined)).toBeNull();
    expect(normaliserMessageDefi(null)).toBeNull();
    expect(normaliserMessageDefi("")).toBeNull();
  });

  it("traite un message composé uniquement d'espaces comme absent", () => {
    expect(normaliserMessageDefi("   \n  ")).toBeNull();
  });

  it("retire les espaces de début et de fin", () => {
    expect(normaliserMessageDefi("  Dispo samedi ?  ")).toBe("Dispo samedi ?");
  });

  it("conserve les retours à la ligne internes", () => {
    expect(normaliserMessageDefi("Samedi ?\nOu dimanche ?")).toBe("Samedi ?\nOu dimanche ?");
  });

  it("accepte un message à la limite exacte", () => {
    const limite = "a".repeat(MESSAGE_DEFI_MAX);
    expect(normaliserMessageDefi(limite)).toBe(limite);
  });

  it("refuse un message plus long que la limite", () => {
    expect(() => normaliserMessageDefi("a".repeat(MESSAGE_DEFI_MAX + 1))).toThrow(/500 caractères/);
  });

  it("mesure la longueur après trim, pas avant", () => {
    expect(normaliserMessageDefi(`  ${"a".repeat(MESSAGE_DEFI_MAX)}  `)).toHaveLength(MESSAGE_DEFI_MAX);
  });
});
