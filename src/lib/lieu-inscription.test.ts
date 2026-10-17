import { describe, expect, it } from "vitest";
import { lieuDepuisMetadonnees, metadonneesLieu } from "./lieu-inscription";

describe("métadonnées de lieu à l'inscription", () => {
  it("conserve un club du catalogue", () => {
    const saisie = { ancre: "club" as const, clubId: "7c9e6679-7425-40de-944b-e07fc1f90ae7" };
    expect(lieuDepuisMetadonnees(metadonneesLieu(saisie))).toEqual(saisie);
  });

  it("conserve un club saisi avec sa commune", () => {
    const saisie = { ancre: "club" as const, nom: "TC Vincennes", codePostal: "94300", codeCommune: "94080" };
    expect(lieuDepuisMetadonnees(metadonneesLieu(saisie))).toEqual(saisie);
  });

  it("conserve un domicile", () => {
    const saisie = { ancre: "domicile" as const, codePostal: "75001" };
    expect(lieuDepuisMetadonnees(metadonneesLieu(saisie))).toEqual(saisie);
  });

  it("ignore des métadonnées sans lieu", () => {
    expect(lieuDepuisMetadonnees({ prenom: "Ada" })).toBeNull();
    expect(lieuDepuisMetadonnees(null)).toBeNull();
    expect(lieuDepuisMetadonnees({ lieu_ancre: "club" })).toBeNull();
  });
});
