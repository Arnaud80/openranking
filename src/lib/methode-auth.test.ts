import { describe, expect, it, vi } from "vitest";
import {
  lireDerniereMethode,
  memoriserDerniereMethode,
  methodeDepuisIdentites,
  normaliserMethodeAuth,
} from "./methode-auth";

describe("normaliserMethodeAuth", () => {
  it("reconnaît les quatre méthodes et l'ancien identifiant Twitter", () => {
    expect(normaliserMethodeAuth("email")).toBe("email");
    expect(normaliserMethodeAuth("google")).toBe("google");
    expect(normaliserMethodeAuth("facebook")).toBe("facebook");
    expect(normaliserMethodeAuth("x")).toBe("x");
    expect(normaliserMethodeAuth("twitter")).toBe("x");
  });

  it("ignore une valeur inconnue", () => {
    expect(normaliserMethodeAuth("github")).toBeNull();
    expect(normaliserMethodeAuth(null)).toBeNull();
    expect(normaliserMethodeAuth("")).toBeNull();
  });
});

describe("methodeDepuisIdentites", () => {
  it("retient l'identité connectée le plus récemment", () => {
    expect(
      methodeDepuisIdentites(
        [
          { provider: "email", last_sign_in_at: "2026-01-01T00:00:00.000Z" },
          { provider: "google", last_sign_in_at: "2026-06-01T00:00:00.000Z" },
          { provider: "x", last_sign_in_at: "2026-03-01T00:00:00.000Z" },
        ],
        "email"
      )
    ).toBe("google");
  });

  it("traite twitter comme X et ignore un fournisseur inconnu", () => {
    expect(
      methodeDepuisIdentites(
        [
          { provider: "github", last_sign_in_at: "2026-08-01T00:00:00.000Z" },
          { provider: "twitter", last_sign_in_at: "2026-02-01T00:00:00.000Z" },
        ],
        "email"
      )
    ).toBe("x");
  });

  it("garde last_sign_in_at quand il est plus récent que updated_at", () => {
    expect(
      methodeDepuisIdentites([
        {
          provider: "x",
          last_sign_in_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-08-01T00:00:00.000Z",
        },
        {
          provider: "google",
          last_sign_in_at: "2026-09-01T00:00:00.000Z",
          updated_at: "2026-02-01T00:00:00.000Z",
        },
      ])
    ).toBe("google");
  });

  it("retient Google quand son updated_at est plus récent que le last_sign_in_at figé de X", () => {
    expect(
      methodeDepuisIdentites([
        {
          provider: "google",
          last_sign_in_at: "2026-10-17T16:18:59.234Z",
          updated_at: "2026-10-31T18:09:24.245Z",
        },
        {
          provider: "x",
          last_sign_in_at: "2026-10-26T07:55:56.439Z",
          updated_at: "2026-10-26T07:55:56.439Z",
        },
      ])
    ).toBe("google");
  });

  it("préfère une date réelle à une identité sans date", () => {
    expect(
      methodeDepuisIdentites([
        { provider: "facebook" },
        { provider: "email", last_sign_in_at: "2026-04-01T00:00:00.000Z" },
      ])
    ).toBe("email");
  });

  it("retombe sur le fournisseur d'origine s'il n'y a pas d'identité reconnue", () => {
    expect(methodeDepuisIdentites([], "facebook")).toBe("facebook");
    expect(methodeDepuisIdentites(null, "twitter")).toBe("x");
    expect(methodeDepuisIdentites([{ provider: "seed" }], "inconnu")).toBeNull();
  });
});

describe("memoriserDerniereMethode", () => {
  it("relit la valeur écrite dans ce navigateur", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (cle: string) => store.get(cle) ?? null,
        setItem: (cle: string, valeur: string) => {
          store.set(cle, valeur);
        },
      },
      dispatchEvent: () => true,
    });
    try {
      memoriserDerniereMethode("x");
      expect(lireDerniereMethode()).toBe("x");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
