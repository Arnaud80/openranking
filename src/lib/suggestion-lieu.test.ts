import { describe, expect, it } from "vitest";
import {
  libelleTypeLieu,
  ordonnerSuggestionsJoueur,
  ordonnerSuggestionsLieu,
  type SuggestionLieu,
} from "@/lib/suggestion-lieu";

const croix: SuggestionLieu = { kind: "commune", id: null, libelle: "Croix" };
const tcCroix: SuggestionLieu = { kind: "club", id: "11111111-1111-1111-1111-111111111111", libelle: "TC Croix" };
const creteil: SuggestionLieu = { kind: "commune", id: null, libelle: "Créteil" };

describe("suggestions de lieu", () => {
  it("affiche le type en toutes lettres", () => {
    expect(libelleTypeLieu("commune")).toBe("ville");
    expect(libelleTypeLieu("club")).toBe("club");
    expect(libelleTypeLieu("joueur")).toBe("joueur");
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

describe("suggestions de joueur", () => {
  const jean: SuggestionLieu = { kind: "joueur", id: "a", libelle: "Jean Dupont" };
  const marie: SuggestionLieu = { kind: "joueur", id: "b", libelle: "Marie Durand" };
  const pierre: SuggestionLieu = { kind: "joueur", id: "c", libelle: "Jean-Pierre Martin" };

  it("retrouve un joueur par son nom, son prénom, ou les deux à l'envers", () => {
    expect(ordonnerSuggestionsJoueur("dupont", [marie, jean]).map((l) => l.libelle)).toEqual(["Jean Dupont", "Marie Durand"]);
    expect(ordonnerSuggestionsJoueur("jean", [marie, jean])[0]?.libelle).toBe("Jean Dupont");
    expect(ordonnerSuggestionsJoueur("dupont jean", [marie, jean])[0]?.libelle).toBe("Jean Dupont");
    expect(ordonnerSuggestionsJoueur("pierre", [jean, pierre])[0]?.libelle).toBe("Jean-Pierre Martin");
  });
});
