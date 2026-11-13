import { describe, expect, it, vi } from "vitest";
import { ESSAIS_GEOCODAGE, lireCommunesGeo, lireJsonGeo, messageEchecGeocodage, suiteApresReferentiel } from "./geocodage";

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

describe("référentiel local", () => {
  const annonay = { code: "07010", nom: "Annonay", latitude: 45.24, longitude: 4.67 };

  it("appelle l'API tant que l'import n'est pas prêt", () => {
    expect(suiteApresReferentiel({ prete: false })).toEqual({ api: true });
  });

  it("répond avec la copie locale, y compris quand elle ne connaît pas le code", () => {
    expect(suiteApresReferentiel({ prete: true, communes: [annonay] })).toEqual({
      api: false,
      communes: [annonay],
    });
    expect(suiteApresReferentiel({ prete: true, communes: [] })).toEqual({ api: false, communes: [] });
  });
});

describe("second essai geo.api.gouv.fr", () => {
  it("nomme un délai dépassé", () => {
    const err = new Error("aborted");
    err.name = "TimeoutError";
    expect(messageEchecGeocodage(err)).toBe("délai dépassé");
    expect(messageEchecGeocodage(new Error("géocodage 503"))).toBe("géocodage 503");
  });

  it("relance une fois après un échec, puis s'arrête", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const corps = [{ nom: "Annonay", code: "07010", centre: { coordinates: [4.67, 45.24] } }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("non", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(corps), { status: 200 }));

    await expect(lireJsonGeo("https://geo.example/communes", fetchImpl, 20)).resolves.toEqual(corps);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith("[géocodage]", "géocodage 503");

    fetchImpl.mockReset();
    fetchImpl.mockRejectedValue(new Error("géocodage 503"));
    await expect(lireJsonGeo("https://geo.example/communes", fetchImpl, 20)).rejects.toThrow("géocodage 503");
    expect(fetchImpl).toHaveBeenCalledTimes(ESSAIS_GEOCODAGE);
    vi.restoreAllMocks();
  });
});
