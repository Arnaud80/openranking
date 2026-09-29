import { describe, expect, it } from "vitest";
import { lireCommunesGeo } from "./geocodage";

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
