import { describe, expect, it } from "vitest";
import { cheminApresConfirmationEmail, cheminInterneSur } from "./safe-redirect";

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
    // Régressions WHATWG : la normalisation des segments « .. » ne doit pas
    // transformer un chemin interne en URL protocol-relative.
    expect(cheminInterneSur("/..//evil.com")).toBe("/");
    expect(cheminInterneSur("/%2e%2e//evil.com")).toBe("/");
    expect(cheminInterneSur("/a/../../..//evil.com")).toBe("/");
  });
});

describe("cheminApresConfirmationEmail", () => {
  it("ajoute ?confirme=1 sur une invitation", () => {
    expect(cheminApresConfirmationEmail("/i/abc")).toBe("/i/abc?confirme=1");
    expect(cheminApresConfirmationEmail("/i/abc?x=1")).toBe("/i/abc?x=1&confirme=1");
  });

  it("laisse les autres destinations intactes", () => {
    expect(cheminApresConfirmationEmail("/")).toBe("/");
    expect(cheminApresConfirmationEmail("/challenges")).toBe("/challenges");
    expect(cheminApresConfirmationEmail("https://evil.com")).toBe("/");
  });
});
