import { describe, expect, it } from "vitest";
import { dateJoueeErreur } from "./match-date";

describe("dateJoueeErreur", () => {
  it("refuse une date absente", () => {
    expect(dateJoueeErreur(undefined)).toMatch(/obligatoire/);
    expect(dateJoueeErreur(null)).toMatch(/obligatoire/);
    expect(dateJoueeErreur("")).toMatch(/obligatoire/);
  });

  it("refuse un format invalide", () => {
    expect(dateJoueeErreur("11/09/2026")).toMatch(/invalide/i);
    expect(dateJoueeErreur("pas une date")).toMatch(/invalide/i);
  });

  it("accepte aujourd'hui", () => {
    const aujourdHui = new Date().toISOString().slice(0, 10);
    expect(dateJoueeErreur(aujourdHui)).toBeNull();
  });

  it("accepte une date passée", () => {
    expect(dateJoueeErreur("2020-01-01")).toBeNull();
  });

  it("tolère demain (décalage horaire joueur/serveur)", () => {
    const demain = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect(dateJoueeErreur(demain)).toBeNull();
  });

  it("refuse une date clairement future", () => {
    const apresDemain = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(dateJoueeErreur(apresDemain)).toMatch(/futur/);
  });
});
