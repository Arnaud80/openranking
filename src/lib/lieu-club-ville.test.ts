import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  lireCommune: vi.fn(),
  lireCommunes: vi.fn(),
}));
vi.mock("@/lib/communes-geo", () => ({
  lireCommuneParCode: mocks.lireCommune,
  lireCommunesLocales: mocks.lireCommunes,
}));
import { resoudreLieu } from "./geocodage";
import { lieuDepuisMetadonnees, metadonneesLieu } from "./lieu-inscription";
import { distanceKm } from "./geo";
import { libelleCommune, departementCommune } from "./departements";
afterEach(() => vi.resetAllMocks());
describe("club localisé par sa commune", () => {
  const paris = {
    code: "75056",
    nom: "Paris",
    codesPostaux: ["75001", "75002"],
    latitude: 48.8566,
    longitude: 2.3522,
  };
  it("ne choisit pas un CP arbitraire et conserve un point utilisable pour les distances", async () => {
    mocks.lireCommune.mockResolvedValue(paris);
    const r = await resoudreLieu({
      ancre: "club",
      nom: "TC Exemple",
      codePostal: "",
      codeCommune: "75056",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lieu.codePostal).toBeNull();
    expect(r.lieu.commune).toBe("Paris");
    expect(
      distanceKm(r.lieu.latitude, r.lieu.longitude, 45.7578, 4.832),
    ).toBeGreaterThan(380);
    expect(mocks.lireCommunes).not.toHaveBeenCalled();
  });
  it("détermine le CP lorsqu'il est unique", async () => {
    mocks.lireCommune.mockResolvedValue({ ...paris, codesPostaux: ["75001"] });
    const r = await resoudreLieu({
      ancre: "club",
      nom: "TC Exemple",
      codePostal: "",
      codeCommune: "75056",
    });
    expect(r.ok && r.lieu.codePostal).toBe("75001");
  });
  it("refuse une ville inconnue ou un service indisponible", async () => {
    mocks.lireCommune.mockResolvedValue(null);
    expect(
      (
        await resoudreLieu({
          ancre: "club",
          nom: "TC",
          codePostal: "",
          codeCommune: "75056",
        })
      ).ok,
    ).toBe(false);
    mocks.lireCommune.mockRejectedValue(new Error("réseau"));
    expect(
      await resoudreLieu({
        ancre: "club",
        nom: "TC",
        codePostal: "",
        codeCommune: "75056",
      }),
    ).toMatchObject({
      ok: false,
      erreur: expect.stringContaining("indisponible"),
    });
  });
  it("préserve les liens de confirmation historiques et les nouveaux sans CP", () => {
    const ancien = {
      ancre: "club" as const,
      nom: "TC",
      codePostal: "75001",
      codeCommune: "75056",
    };
    const nouveau = { ...ancien, codePostal: "" };
    expect(lieuDepuisMetadonnees(metadonneesLieu(ancien))).toEqual(ancien);
    expect(lieuDepuisMetadonnees(metadonneesLieu(nouveau))).toEqual(nouveau);
    expect(
      lieuDepuisMetadonnees({ lieu_ancre: "club", lieu_nom: "TC" }),
    ).toBeNull();
  });
  it("distingue métropole, Corse et outre-mer sans publier un CP fictif", () => {
    expect(departementCommune("2A004")).toBe("Corse-du-Sud (2A)");
    expect(departementCommune("97411")).toBe("La Réunion (974)");
    expect(libelleCommune("Paris", "75056", null)).toBe("Paris · Paris (75)");
    expect(libelleCommune("Paris", null, null)).toBe("Paris");
  });
});
