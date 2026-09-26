import { describe, expect, it } from "vitest";
import { raisonRefusAnnulationDefiAccepte, type MatchDefiAccepte } from "./annuler-defi-accepte";

const JOUEUR_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const JOUEUR_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TIERS = "cccccccc-cccc-cccc-cccc-cccccccccccc";

function match(partiel: Partial<MatchDefiAccepte> = {}): MatchDefiAccepte {
  return {
    joueur1_id: JOUEUR_A,
    joueur2_id: JOUEUR_B,
    challenge_id: "defi-1",
    tournament_id: null,
    statut: "en_attente",
    score_propose: null,
    ...partiel,
  };
}

describe("raisonRefusAnnulationDefiAccepte", () => {
  it("autorise les deux joueurs du défi tant qu'aucun score n'est saisi", () => {
    expect(raisonRefusAnnulationDefiAccepte(match(), JOUEUR_A)).toBeNull();
    expect(raisonRefusAnnulationDefiAccepte(match(), JOUEUR_B)).toBeNull();
  });

  it("refuse un tiers", () => {
    expect(raisonRefusAnnulationDefiAccepte(match(), TIERS)).toMatch(/Non autorisé/);
  });

  it("refuse un match qui n'est pas né d'un défi", () => {
    expect(raisonRefusAnnulationDefiAccepte(match({ challenge_id: null }), JOUEUR_A)).toMatch(/défi accepté/);
    expect(raisonRefusAnnulationDefiAccepte(match({ tournament_id: "tournoi-1" }), JOUEUR_A)).toMatch(
      /défi accepté/
    );
  });

  it("refuse dès qu'un score est saisi ou que le match n'est plus à jouer", () => {
    expect(raisonRefusAnnulationDefiAccepte(match({ score_propose: "6-4 6-3" }), JOUEUR_A)).toMatch(/score/);
    expect(raisonRefusAnnulationDefiAccepte(match({ statut: "contre_proposition" }), JOUEUR_B)).toMatch(/score/);
    expect(raisonRefusAnnulationDefiAccepte(match({ statut: "annule" }), JOUEUR_A)).toMatch(/terminé/);
    expect(raisonRefusAnnulationDefiAccepte(match({ statut: "valide" }), JOUEUR_A)).toMatch(/terminé/);
  });
});
