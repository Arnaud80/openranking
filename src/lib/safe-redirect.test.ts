import { describe, expect, it } from "vitest";
import { cheminInterneSur } from "./safe-redirect";

describe("cheminInterneSur", () => {
  it("laisse passer un chemin interne", () => {
    expect(cheminInterneSur("/challenges")).toBe("/challenges");
    expect(cheminInterneSur("/tournaments/abc?x=1")).toBe("/tournaments/abc?x=1");
    expect(cheminInterneSur("/a#section")).toBe("/a#section");
  });

  it("renvoie / par défaut pour vide/null", () => {
    expect(cheminInterneSur(null)).toBe("/");
    expect(cheminInterneSur(undefined)).toBe("/");
    expect(cheminInterneSur("")).toBe("/");
  });

  it("neutralise les tentatives d'open redirect (faille M1)", () => {
    expect(cheminInterneSur("https://evil.com")).toBe("/");
    expect(cheminInterneSur("http://evil.com/path")).toBe("/");
    expect(cheminInterneSur("//evil.com")).toBe("/");
    expect(cheminInterneSur("/\\evil.com")).toBe("/");
    expect(cheminInterneSur("\\/evil.com")).toBe("/");
    // Forme "userinfo" : `@evil.com` seul n'est pas un chemin absolu -> rejeté.
    expect(cheminInterneSur("@evil.com")).toBe("/");
    // Un chemin contenant un backslash ou un saut de ligne est rejeté.
    expect(cheminInterneSur("/a\\b")).toBe("/");
    expect(cheminInterneSur("/a\nb")).toBe("/");
  });
});
