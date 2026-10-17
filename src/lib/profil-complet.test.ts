import { describe, expect, it } from "vitest";
import { MESSAGE_PROFIL_INCOMPLET, raisonProfilIncomplet } from "./profil-complet";

describe("raisonProfilIncomplet", () => {
  it("accepte un prénom, un nom et un club", () => {
    expect(raisonProfilIncomplet({ prenom: "Jean", nom: "Dupont", ancre_geo: "club" })).toBeNull();
  });

  it("accepte une ville de résidence à la place du club", () => {
    expect(raisonProfilIncomplet({ prenom: "Jean", nom: "Dupont", ancre_geo: "domicile" })).toBeNull();
  });

  it("refuse un profil sans nom ou sans lieu", () => {
    expect(raisonProfilIncomplet({ prenom: "Jean", nom: "  ", ancre_geo: "club" })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet({ prenom: "Jean", nom: "Dupont", ancre_geo: null })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet(null)).toBe(MESSAGE_PROFIL_INCOMPLET);
  });
});
