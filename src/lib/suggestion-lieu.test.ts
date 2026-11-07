import { describe, expect, it } from "vitest";
import { libelleTypeLieu, ordonnerSuggestionsLieu, type SuggestionLieu } from "@/lib/suggestion-lieu";

const croix: SuggestionLieu = { kind: "commune", id: null, libelle: "Croix" };
const tcCroix: SuggestionLieu = { kind: "club", id: "11111111-1111-1111-1111-111111111111", libelle: "TC Croix" };
const creteil: SuggestionLieu = { kind: "commune", id: null, libelle: "Créteil" };

describe("suggestions de lieu", () => {
  it("affiche le type en toutes lettres", () => {
    expect(libelleTypeLieu("commune")).toBe("ville");
    expect(libelleTypeLieu("club")).toBe("club");
  });

  it("remonte TC Croix pour « cr », après la ville qui commence par ces lettres", () => {
    expect(ordonnerSuggestionsLieu("cr", [tcCroix, creteil, croix])).toEqual([creteil, croix, tcCroix]);
  });

  it("garde au plus huit lignes", () => {
    const lignes = Array.from({ length: 12 }, (_, i) => ({
      kind: "commune" as const,
      id: null,
      libelle: `Ville ${String.fromCharCode(65 + i)}`,
    }));
    expect(ordonnerSuggestionsLieu("v", lignes)).toHaveLength(8);
  });
});
