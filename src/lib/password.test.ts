import { describe, expect, it } from "vitest";
import { validatePassword } from "./password";

describe("validatePassword", () => {
  it("accepte un mot de passe qui respecte toutes les règles", () => {
    const result = validatePassword("Sup3r$ecure!Pass");
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("refuse un mot de passe trop court", () => {
    const result = validatePassword("Sh0rt!");
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("Au moins 12 caractères.");
  });

  it("refuse un mot de passe sans majuscule", () => {
    const result = validatePassword("nomajuscule1!");
    expect(result.errors).toContain("Au moins une majuscule.");
  });

  it("refuse un mot de passe sans minuscule", () => {
    const result = validatePassword("NOMINUSCULE1!");
    expect(result.errors).toContain("Au moins une minuscule.");
  });

  it("refuse un mot de passe sans chiffre", () => {
    const result = validatePassword("PasDeChiffreIci!");
    expect(result.errors).toContain("Au moins un chiffre.");
  });

  it("refuse un mot de passe sans caractère spécial", () => {
    const result = validatePassword("PasDeSpecialIci1");
    expect(result.errors).toContain("Au moins un caractère spécial.");
  });

  it("cumule plusieurs erreurs si plusieurs règles échouent", () => {
    const result = validatePassword("court");
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
  });
});
