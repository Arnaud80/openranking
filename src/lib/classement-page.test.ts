import { describe, expect, it } from "vitest";
import {
  hrefClassement,
  lireClubId,
  lireJoueurId,
  lirePage,
  lireVille,
  nbPages,
  offsetCentre,
  pagePrecedente,
  pageSuivante,
  pagesAffichees,
  offsetDansListe,
  titreListeClassement,
  tranche,
} from "./classement-page";

describe("lirePage", () => {
  it("laisse la page absente pour pouvoir centrer le joueur", () => {
    expect(lirePage(undefined)).toBeNull();
    expect(lirePage("")).toBeNull();
  });

  it("revient à la page 1 quand le paramètre est illisible", () => {
    expect(lirePage("0")).toBe(1);
    expect(lirePage("-3")).toBe(1);
    expect(lirePage("2.5")).toBe(1);
    expect(lirePage("abc")).toBe(1);
    expect(lirePage("0002")).toBe(1);
  });

  it("accepte un entier positif borné", () => {
    expect(lirePage("1")).toBe(1);
    expect(lirePage("12")).toBe(12);
    expect(lirePage("99999")).toBe(99999);
    expect(lirePage("100000")).toBe(1);
  });
});

describe("nbPages", () => {
  it("compte les pages et garde une page vide quand il n'y a personne", () => {
    expect(nbPages(0, 25)).toBe(1);
    expect(nbPages(25, 25)).toBe(1);
    expect(nbPages(26, 25)).toBe(2);
    expect(nbPages(10, 0)).toBe(1);
  });
});

describe("tranche", () => {
  it("découpe sans renuméroter", () => {
    expect(tranche([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(tranche([1, 2], 3, 2)).toEqual([]);
  });
});

describe("pagesAffichees", () => {
  it("liste toutes les pages quand il y en a peu", () => {
    expect(pagesAffichees(2, 4)).toEqual([1, 2, 3, 4]);
  });

  it("ellipse les pages éloignées", () => {
    expect(pagesAffichees(5, 10)).toEqual([1, "…", 4, 5, 6, "…", 10]);
    expect(pagesAffichees(1, 10)).toEqual([1, 2, "…", 10]);
    expect(pagesAffichees(10, 10)).toEqual([1, "…", 9, 10]);
  });
});

describe("offsetCentre", () => {
  it("place le joueur au milieu, et le cale au bord près des extrémités", () => {
    expect(offsetCentre(15, 10, 28)).toBe(10);
    expect(offsetCentre(14, 10, 28)).toBe(9);
    expect(offsetCentre(1, 10, 28)).toBe(0);
    expect(offsetCentre(28, 10, 28)).toBe(18);
    expect(offsetCentre(20, 25, 28)).toBe(3);
  });

  it("ne borne pas tant que l'effectif est inconnu", () => {
    expect(offsetCentre(28, 10)).toBe(23);
  });
});

describe("pages voisines", () => {
  it("recule d'une page numérotée et avance après la fenêtre", () => {
    expect(pagePrecedente(0, 10)).toBeNull();
    expect(pagePrecedente(9, 10)).toBe(1);
    expect(pagePrecedente(10, 10)).toBe(1);
    expect(pageSuivante(0, 10, 28)).toBe(2);
    expect(pageSuivante(9, 10, 28)).toBe(3);
    expect(pageSuivante(18, 10, 28)).toBeNull();
  });
});

describe("hrefClassement", () => {
  it("omet la query sur la première page du classement ELO", () => {
    expect(hrefClassement("/", 1, null)).toBe("/");
    expect(hrefClassement("/classement", 1, null)).toBe("/classement");
    expect(hrefClassement("/challenges/new", 1, null)).toBe("/challenges/new");
  });

  it("conserve le rayon et la page", () => {
    expect(hrefClassement("/classement", 2, 25)).toBe("/classement?rayon=25&page=2");
    expect(hrefClassement("/", 1, 10)).toBe("/?rayon=10");
  });

  it("écrit ?page=1 quand l'URL nue centre le joueur", () => {
    expect(hrefClassement("/", 1, null, { pageUneExplicite: true })).toBe("/?page=1");
    expect(hrefClassement("/classement", 1, null, { pageUneExplicite: true })).toBe("/classement?page=1");
  });

  it("conserve la ville et le club, et revient à la page 1 sans paramètre", () => {
    expect(hrefClassement("/", 1, 100, { ville: "Croix", club: "11111111-1111-1111-1111-111111111111" })).toBe(
      "/?rayon=100&ville=Croix&club=11111111-1111-1111-1111-111111111111"
    );
    expect(hrefClassement("/classement", 2, null, { ville: "Croix" })).toBe("/classement?ville=Croix&page=2");
    expect(hrefClassement("/challenges/new", 1, 25, { ville: "Croix" })).toBe(
      "/challenges/new?rayon=25&ville=Croix"
    );
  });

  it("un joueur choisi retire la distance, la ville et le club", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(hrefClassement("/", 1, 25, { ville: "Croix", club: id, joueur: id })).toBe(`/?joueur=${id}`);
    expect(hrefClassement("/challenges/new", 2, null, { joueur: id })).toBe(
      `/challenges/new?joueur=${id}&page=2`
    );
  });
});

describe("filtres lieu", () => {
  it("lit une ville et refuse un identifiant de club illisible", () => {
    expect(lireVille("  Croix ")).toBe("Croix");
    expect(lireVille("")).toBeNull();
    expect(lireClubId("11111111-1111-1111-1111-111111111111")).toBe("11111111-1111-1111-1111-111111111111");
    expect(lireClubId("croix")).toBeNull();
    expect(lireJoueurId("11111111-1111-1111-1111-111111111111")).toBe("11111111-1111-1111-1111-111111111111");
    expect(lireJoueurId("camille")).toBeNull();
  });

  it("nomme la liste selon les filtres actifs", () => {
    expect(titreListeClassement({ rayon: 100, ville: "Croix", clubNom: "TC Croix" })).toBe(
      "Classement dans un rayon de 100 km"
    );
    expect(titreListeClassement({ rayon: 10, ville: null, clubNom: null })).toBe(
      "Classement dans un rayon de 10 km"
    );
    expect(titreListeClassement({ rayon: null, ville: "Croix", clubNom: null })).toBe("Classement de Croix");
    expect(titreListeClassement({ rayon: null, ville: null, clubNom: "TC Croix" })).toBe(
      "Classement de TC Croix"
    );
    expect(titreListeClassement({ rayon: null, ville: "Croix", clubNom: "TC Croix" })).toBe(
      "Classement de TC Croix à Croix"
    );
    expect(titreListeClassement({ rayon: null, ville: null, clubNom: null })).toBe("Classement national");
    expect(
      titreListeClassement({ rayon: 10, ville: "Croix", clubNom: "TC Croix", joueurNom: "Camille Martin" })
    ).toBe("Classement de Camille Martin");
  });
});

describe("offsetDansListe", () => {
  it("centre le joueur tant qu'aucune page n'est demandée", () => {
    expect(offsetDansListe(9, null, 10, 40)).toBe(5);
    expect(offsetDansListe(0, null, 10, 40)).toBe(0);
  });

  it("respecte la page demandée, et part du haut s'il n'est pas dans la liste", () => {
    expect(offsetDansListe(9, 1, 10, 40)).toBe(0);
    expect(offsetDansListe(9, 2, 10, 40)).toBe(10);
    expect(offsetDansListe(-1, null, 10, 40)).toBe(0);
  });
});
