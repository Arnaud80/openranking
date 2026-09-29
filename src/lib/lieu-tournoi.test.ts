import { describe, expect, it } from "vitest";
import {
  clubIdDuLieu,
  codeCommuneDuLieu,
  libelleLieuTournoi,
  lireSaisieLieuTournoi,
  titreLieuTournoi,
} from "./lieu-tournoi";

describe("lieu de rattachement d'un tournoi", () => {
  it("affiche le club et la commune, ou seulement la ville", () => {
    expect(libelleLieuTournoi({ ancre: "club", club: "TC Croix", commune: "Croix" })).toBe("TC Croix · Croix");
    expect(libelleLieuTournoi({ ancre: "commune", club: null, commune: "Annonay" })).toBe("Annonay");
    expect(libelleLieuTournoi({ ancre: null, club: "Hérité", commune: "Lille" })).toBeNull();
    expect(titreLieuTournoi("club")).toBe("Club de rattachement");
    expect(titreLieuTournoi("commune")).toBe("Ville de rattachement");
  });

  it("relit un club du catalogue sans reprendre le nom saisi", () => {
    const lu = lireSaisieLieuTournoi({
      ancre: "club",
      clubId: "11111111-1111-1111-1111-111111111111",
      nom: "autre",
      codePostal: "59170",
      codeCommune: "",
    });
    expect(lu).toEqual({
      ok: true,
      saisie: { ancre: "club", clubId: "11111111-1111-1111-1111-111111111111" },
    });
  });

  it("relit une ville et refuse un code postal incomplet", () => {
    expect(
      lireSaisieLieuTournoi({
        ancre: "commune",
        clubId: "",
        nom: "",
        codePostal: "07100",
        codeCommune: "07010",
      })
    ).toEqual({
      ok: true,
      saisie: { ancre: "commune", codePostal: "07100", codeCommune: "07010" },
    });
    const refuse = lireSaisieLieuTournoi({
      ancre: "commune",
      clubId: "",
      nom: "",
      codePostal: "710",
      codeCommune: "",
    });
    expect(refuse.ok).toBe(false);
  });

  it("extrait l'identifiant ou le code commune du lieu confirmé", () => {
    const club = {
      ancre: "club" as const,
      clubId: "abc",
      nom: "TC",
      commune: "Croix",
      codePostal: "59170",
    };
    const ville = {
      ancre: "commune" as const,
      codePostal: "07100",
      codeCommune: "07010",
      commune: "Annonay",
    };
    expect(clubIdDuLieu(club)).toBe("abc");
    expect(codeCommuneDuLieu(club)).toBe("");
    expect(clubIdDuLieu(ville)).toBe("");
    expect(codeCommuneDuLieu(ville)).toBe("07010");
  });
});
