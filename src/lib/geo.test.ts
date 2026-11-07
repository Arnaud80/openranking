import { describe, expect, it } from "vitest";
import {
  cleNomClub,
  codeCommuneValide,
  coordonneesEnFrance,
  distanceKm,
  libelleDistance,
  libelleLieu,
  motifRechercheClub,
  normaliserCodePostal,
  saisieCodePostal,
  codePostalNouveau,
  normaliserNomClub,
  normaliserRechercheClub,
  prefixeFiltre,
  rayonKm,
} from "./geo";

describe("code postal et nom de club", () => {
  it("accepte un code postal à 5 chiffres", () => {
    expect(normaliserCodePostal(" 07100 ")).toBe("07100");
    expect(normaliserCodePostal("75001")).toBe("75001");
  });

  it("refuse un code incomplet ou du texte", () => {
    expect(normaliserCodePostal("7100")).toBeNull();
    expect(normaliserCodePostal("071000")).toBeNull();
    expect(normaliserCodePostal("ABCDE")).toBeNull();
    expect(normaliserCodePostal("")).toBeNull();
  });

  it("ne garde que 5 chiffres dans la saisie", () => {
    expect(saisieCodePostal("59 790")).toBe("59790");
    expect(saisieCodePostal("597901")).toBe("59790");
    expect(saisieCodePostal("59a7")).toBe("597");
    expect(saisieCodePostal("")).toBe("");
  });

  it("ignore un code postal déjà pris en compte", () => {
    expect(codePostalNouveau("", "80310")).toBe("80310");
    expect(codePostalNouveau("80310", "80 310")).toBeNull();
    expect(codePostalNouveau("80310", "80310")).toBeNull();
    expect(codePostalNouveau("8031", "80310")).toBe("80310");
    expect(codePostalNouveau("", "")).toBeNull();
  });

  it("normalise le nom du club", () => {
    expect(normaliserNomClub("  Tennis   Club  ")).toBe("Tennis Club");
    expect(normaliserNomClub("")).toBeNull();
    expect(normaliserNomClub("a".repeat(81))).toBeNull();
  });

  it("nettoie une recherche avant le filtre du catalogue", () => {
    expect(normaliserRechercheClub(`  tennis "club"  `)).toBe("tennis club");
    expect(normaliserRechercheClub("a")).toBeNull();
    expect(normaliserRechercheClub("")).toBeNull();
    expect(normaliserRechercheClub("100%_")).toBe("100");
  });

  it("dédoublonne sans accents et construit le motif de recherche", () => {
    expect(cleNomClub(normaliserNomClub("  Tennis   Élan  ")!)).toBe("tennis elan");
    expect(motifRechercheClub("Élan")).toBe("%elan%");
    expect(motifRechercheClub("%")).toBeNull();
  });
});

describe("identifiants", () => {
  it("valide un code commune, y compris la Corse", () => {
    expect(codeCommuneValide("07010")).toBe(true);
    expect(codeCommuneValide("2A004")).toBe(true);
    expect(codeCommuneValide("2a004")).toBe(true);
    expect(codeCommuneValide("7100")).toBe(false);
  });

  it("accepte un préfixe dès le premier caractère, sans joker", () => {
    expect(prefixeFiltre("c")).toBe("c");
    expect(prefixeFiltre("  TC ")).toBe("TC");
    expect(prefixeFiltre("a%_")).toBe("a");
    expect(prefixeFiltre("")).toBeNull();
    expect(prefixeFiltre("   ")).toBeNull();
  });

  it("n'accepte que les rayons proposés", () => {
    expect(rayonKm("25")).toBe(25);
    expect(rayonKm("15")).toBeNull();
    expect(rayonKm(undefined)).toBeNull();
  });
});

describe("distance", () => {
  it("vaut 0 sur le même point", () => {
    expect(distanceKm(45.24, 4.67, 45.24, 4.67)).toBe(0);
  });

  it("situe Paris et Lyon à environ 390 km", () => {
    const km = distanceKm(48.8566, 2.3522, 45.7578, 4.832);
    expect(km).toBeGreaterThanOrEqual(385);
    expect(km).toBeLessThanOrEqual(400);
  });

  it("formule le libellé", () => {
    expect(libelleDistance(0)).toBe("à moins d'1 km");
    expect(libelleDistance(12)).toBe("à 12 km");
    expect(libelleDistance(null)).toBeNull();
  });
});

describe("libellé public", () => {
  it("affiche le club, ou la commune sans le code postal du domicile", () => {
    expect(libelleLieu({ ancre: "club", club: "TC Bernis", commune: "Bernis" })).toBe("TC Bernis");
    expect(libelleLieu({ ancre: "domicile", club: null, commune: "Annonay" })).toBe("Sans club · Annonay");
    expect(libelleLieu({ ancre: null, club: "Club hérité", commune: null })).toBe("Club hérité");
    expect(libelleLieu({ ancre: "domicile", club: null, commune: null })).toBeNull();
  });
});

describe("emprise", () => {
  it("garde la métropole et l'outre-mer, pas le point zéro", () => {
    expect(coordonneesEnFrance(45.24, 4.67)).toBe(true);
    expect(coordonneesEnFrance(-21.1, 55.5)).toBe(true);
    expect(coordonneesEnFrance(0, 0)).toBe(false);
    expect(coordonneesEnFrance(48.8, 200)).toBe(false);
  });
});
