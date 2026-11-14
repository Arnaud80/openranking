import { afterEach, describe, expect, it, vi } from "vitest";
import { accepterMesure, mesureRefusee, refuserMesure, urlMesuree } from "./mesure-audience";

describe("urlMesuree", () => {
  it("retire les paramètres qui ne sont pas des filtres publics", () => {
    expect(urlMesuree("https://www.openranking.fr/login?next=%2Fi%2Fsecret&code=abc")).toBe(
      "https://www.openranking.fr/login"
    );
  });

  it("garde les filtres du classement et leur ordre", () => {
    expect(
      urlMesuree("https://www.openranking.fr/?rayon=25&ville=Lyon&club=abc&page=2&jeton=secret")
    ).toBe("https://www.openranking.fr/?rayon=25&ville=Lyon&club=abc&page=2");
  });

  it("ne compte pas une invitation", () => {
    expect(
      urlMesuree("https://www.openranking.fr/?joueur=11111111-1111-1111-1111-111111111111")
    ).toBe("https://www.openranking.fr/");
    expect(urlMesuree("https://www.openranking.fr/i/jeton-secret")).toBeNull();
    expect(urlMesuree("https://www.openranking.fr/i")).toBeNull();
  });

  it("laisse une fiche joueur publique", () => {
    expect(
      urlMesuree("https://www.openranking.fr/players/11111111-1111-1111-1111-111111111111")
    ).toBe("https://www.openranking.fr/players/11111111-1111-1111-1111-111111111111");
  });

  it("retire le fragment", () => {
    expect(urlMesuree("https://www.openranking.fr/aide#scores")).toBe(
      "https://www.openranking.fr/aide"
    );
  });

  it("ignore une adresse illisible", () => {
    expect(urlMesuree("pas une url")).toBeNull();
  });
});

describe("refus de mesure", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mémorise le refus sur cet appareil et permet de le retirer", () => {
    const memoire = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (cle: string) => memoire.get(cle) ?? null,
        setItem: (cle: string, valeur: string) => {
          memoire.set(cle, valeur);
        },
        removeItem: (cle: string) => {
          memoire.delete(cle);
        },
      },
    });
    expect(mesureRefusee()).toBe(false);
    refuserMesure();
    expect(mesureRefusee()).toBe(true);
    accepterMesure();
    expect(mesureRefusee()).toBe(false);
  });
});
