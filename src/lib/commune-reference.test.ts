import { describe, expect, it } from "vitest";
import { lireCommuneComplete } from "./communes-geo";

describe("lecture canonique d'une commune pour le club", () => {
  it("lit le centre officiel dans l'ordre longitude/latitude et tous les CP possibles", () => {
    expect(
      lireCommuneComplete({
        code: "75056",
        nom: "Paris",
        codesPostaux: ["75001", "75002"],
        centre: { coordinates: [2.35, 48.85] },
      }),
    ).toEqual({
      code: "75056",
      nom: "Paris",
      codesPostaux: ["75001", "75002"],
      latitude: 48.85,
      longitude: 2.35,
    });
  });
  it("lit la copie locale et déduplique ses codes postaux", () => {
    expect(
      lireCommuneComplete({
        code: "59350",
        nom: "Lille",
        codes_postaux: ["59000", "59000"],
        latitude: 50.63,
        longitude: 3.06,
      })?.codesPostaux,
    ).toEqual(["59000"]);
  });
  it("refuse une commune sans point utilisable, sans CP valides ou sans code canonique", () => {
    const valide = {
      code: "75056",
      nom: "Paris",
      codesPostaux: ["75001"],
      centre: { coordinates: [2.35, 48.85] },
    };
    for (const r of [
      null,
      { ...valide, centre: undefined },
      { ...valide, code: "Paris" },
      { ...valide, codesPostaux: ["ABCDE"] },
      { ...valide, codesPostaux: [] },
      { ...valide, centre: { coordinates: [0, 0] } },
    ])
      expect(lireCommuneComplete(r)).toBeNull();
  });
});
