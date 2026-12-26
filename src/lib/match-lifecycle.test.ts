import { describe, expect, it } from "vitest";
import { raisonActionMatch, type EtatMatchLifecycle } from "./match-lifecycle";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const ORG = "33333333-3333-3333-3333-333333333333";

function match(overrides: Partial<EtatMatchLifecycle> = {}): EtatMatchLifecycle {
  return {
    joueur1_id: A,
    joueur2_id: B,
    statut: "en_attente",
    score_propose: null,
    propose_par_id: null,
    tournament_id: null,
    organisateur_id: null,
    ...overrides,
  };
}

const avecScore = (overrides: Partial<EtatMatchLifecycle> = {}) =>
  match({ score_propose: "6-4 6-4", propose_par_id: A, ...overrides });

describe("cycle de vie des matchs", () => {
  it("accepte une première proposition par un participant sur un match vierge", () => {
    expect(raisonActionMatch(match(), "proposition_initiale", A)).toBeNull();
    expect(raisonActionMatch(match(), "proposition_initiale", B)).toBeNull();
  });

  it("refuse un tiers et une seconde proposition initiale", () => {
    expect(raisonActionMatch(match(), "proposition_initiale", ORG)).toBe("Non autorisé");
    expect(raisonActionMatch(avecScore(), "proposition_initiale", B)).toMatch(/déjà été proposé/);
  });

  it("réserve validation, contre-proposition et litige à l'adversaire du proposant", () => {
    for (const action of ["validation", "contre_proposition", "litige"] as const) {
      expect(raisonActionMatch(avecScore(), action, B)).toBeNull();
      expect(raisonActionMatch(avecScore(), action, A)).toMatch(/propre score/);
      expect(raisonActionMatch(avecScore(), action, ORG)).toBe("Non autorisé");
    }
  });

  it("interdit toute réouverture ou réécriture d'un match terminal", () => {
    for (const statut of ["valide", "valide_auto", "annule"] as const) {
      const terminal = avecScore({ statut, vainqueur_id: A } as Partial<EtatMatchLifecycle>);
      for (const action of ["proposition_initiale", "validation", "contre_proposition", "litige", "saisie_organisateur"] as const) {
        expect(raisonActionMatch(terminal, action, action === "saisie_organisateur" ? ORG : B)).toMatch(/déjà clôturé/);
      }
    }
  });

  it("ne fait jamais sortir un litige du circuit ELO par une action applicative", () => {
    const litige = avecScore({ statut: "litige" });
    for (const action of ["proposition_initiale", "validation", "contre_proposition", "litige", "saisie_organisateur"] as const) {
      expect(raisonActionMatch(litige, action, action === "saisie_organisateur" ? ORG : B)).toMatch(/litige/);
    }
  });

  it("autorise seulement l'organisateur du tournoi, sur un match non terminal", () => {
    const tournoi = avecScore({ tournament_id: "44444444-4444-4444-4444-444444444444", organisateur_id: ORG });
    expect(raisonActionMatch(tournoi, "saisie_organisateur", ORG)).toBeNull();
    expect(raisonActionMatch({ ...tournoi, score_propose: null, propose_par_id: null }, "saisie_organisateur", ORG)).toBeNull();
    expect(raisonActionMatch(tournoi, "saisie_organisateur", A)).toBe("Non autorisé");
    expect(raisonActionMatch(match(), "saisie_organisateur", ORG)).toMatch(/aucun tournoi/);
  });
});
