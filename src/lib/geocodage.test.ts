import { describe, expect, it } from "vitest";
import { lireCentreInstallation, lireCommunesGeo, lireInstallationsDataEs } from "./geocodage";

describe("Data ES", () => {
  const json = {
    results: [
      {
        numero: "I301234567",
        nom: "  CLUB DE TENNIS DE BERNIS ",
        commune: "Bernis",
        cp: "30620",
        coordonnees: { lon: 4.284, lat: 43.764 },
      },
      { numero: "mauvais id !", nom: "TENNIS", commune: "X", cp: "75001" },
      { numero: "I0001", nom: "", commune: "X", cp: "75001" },
    ],
  };

  it("ne garde que les installations exploitables, sans leurs coordonnées", () => {
    expect(lireInstallationsDataEs(json)).toEqual([
      { installationId: "I301234567", nom: "CLUB DE TENNIS DE BERNIS", commune: "Bernis", codePostal: "30620" },
    ]);
  });

  it("relit le GPS seulement pour une fiche unique et en France", () => {
    expect(lireCentreInstallation({ results: [json.results[0]] })?.latitude).toBe(43.764);
    expect(lireCentreInstallation(json)).toBeNull();
    expect(
      lireCentreInstallation({
        results: [{ ...json.results[0], coordonnees: { lon: 0, lat: 0 } }],
      })
    ).toBeNull();
  });
});

describe("geo.api.gouv.fr", () => {
  it("lit le centroïde (longitude, latitude) et ignore une commune sans centre", () => {
    const communes = lireCommunesGeo([
      { nom: "Annonay", code: "07010", centre: { type: "Point", coordinates: [4.67, 45.24] } },
      { nom: "Sans point", code: "07011" },
      { nom: "Hors zone", code: "07012", centre: { coordinates: [200, 10] } },
    ]);
    expect(communes).toEqual([{ code: "07010", nom: "Annonay", latitude: 45.24, longitude: 4.67 }]);
  });
});
