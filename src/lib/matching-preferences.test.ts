import { describe, expect, it } from "vitest";
import { verifierCompatibiliteDefi, verifierCompatibiliteTournoi } from "./matching-preferences";

describe("verifierCompatibiliteDefi", () => {
  it("autorise deux joueurs 'peu importe' quel que soit leur sexe", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: "M", preferenceMixite: "peu_importe" },
        { sexe: "F", preferenceMixite: "peu_importe" }
      )
    ).toBeNull();
  });

  it("autorise deux joueurs non-mixtes du même sexe", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: "M", preferenceMixite: "non_mixte" },
        { sexe: "M", preferenceMixite: "non_mixte" }
      )
    ).toBeNull();
  });

  it("bloque si l'un des deux est non-mixte et qu'ils ne sont pas du même sexe", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: "M", preferenceMixite: "non_mixte" },
        { sexe: "F", preferenceMixite: "peu_importe" }
      )
    ).not.toBeNull();
  });

  it("bloque même si c'est l'adversaire (pas le joueur non-mixte) qui a un sexe différent", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: "F", preferenceMixite: "peu_importe" },
        { sexe: "M", preferenceMixite: "non_mixte" }
      )
    ).not.toBeNull();
  });

  it("bloque si une préférence non-mixte est en jeu et qu'un sexe est manquant", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: null, preferenceMixite: "peu_importe" },
        { sexe: "M", preferenceMixite: "non_mixte" }
      )
    ).not.toBeNull();
  });

  it("autorise un sexe manquant tant que personne n'est non-mixte", () => {
    expect(
      verifierCompatibiliteDefi(
        { sexe: null, preferenceMixite: "peu_importe" },
        { sexe: "M", preferenceMixite: "peu_importe" }
      )
    ).toBeNull();
  });
});

describe("verifierCompatibiliteTournoi", () => {
  it("autorise n'importe quel sexe pour un tournoi mixte", () => {
    expect(verifierCompatibiliteTournoi("mixte", "F")).toBeNull();
    expect(verifierCompatibiliteTournoi("mixte", "M")).toBeNull();
    expect(verifierCompatibiliteTournoi("mixte", null)).toBeNull();
  });

  it("autorise un homme sur un tournoi masculin", () => {
    expect(verifierCompatibiliteTournoi("masculin", "M")).toBeNull();
  });

  it("bloque une femme sur un tournoi masculin", () => {
    expect(verifierCompatibiliteTournoi("masculin", "F")).not.toBeNull();
  });

  it("bloque un homme sur un tournoi féminin", () => {
    expect(verifierCompatibiliteTournoi("feminin", "M")).not.toBeNull();
  });

  it("bloque un sexe non déclaré sur un tournoi non-mixte", () => {
    expect(verifierCompatibiliteTournoi("masculin", null)).not.toBeNull();
    expect(verifierCompatibiliteTournoi("feminin", null)).not.toBeNull();
  });

  it("respecte la préférence non_mixte sans bloquer un tournoi d'un seul sexe", () => {
    expect(verifierCompatibiliteTournoi("mixte", "F", "non_mixte")).not.toBeNull();
    expect(verifierCompatibiliteTournoi("mixte", "M", "non_mixte")).not.toBeNull();
    expect(verifierCompatibiliteTournoi("feminin", "F", "non_mixte")).toBeNull();
    expect(verifierCompatibiliteTournoi("masculin", "M", "non_mixte")).toBeNull();
  });
});
