import { describe, expect, it } from "vitest";
import { emailInviteErreur, masquerEmail, normaliserEmailInvite } from "./invite-email";

describe("normaliserEmailInvite", () => {
  it("trim et minuscules", () => {
    expect(normaliserEmailInvite("  Jean.Dupont@Club.FR ")).toBe("jean.dupont@club.fr");
  });
});

describe("emailInviteErreur", () => {
  it("refuse le vide", () => {
    expect(emailInviteErreur("")).toBe("L'adresse email est obligatoire.");
    expect(emailInviteErreur("   ")).toBe("L'adresse email est obligatoire.");
  });

  it("refuse une adresse mal formée, trop longue, ou avec un saut de ligne", () => {
    expect(emailInviteErreur("pas-un-email")).toBe("Adresse email invalide.");
    expect(emailInviteErreur("a@b")).toBe("Adresse email invalide.");
    expect(emailInviteErreur("a\nb@c.d")).toBe("Adresse email invalide.");
    expect(emailInviteErreur(`${"a".repeat(250)}@x.fr`)).toBe("Adresse email invalide.");
  });

  it("accepte une adresse usuelle", () => {
    expect(emailInviteErreur("joueur@example.com")).toBeNull();
    expect(emailInviteErreur("  Joueur@Example.COM ")).toBeNull();
  });
});

describe("masquerEmail", () => {
  it("masque la partie locale", () => {
    expect(masquerEmail("jean.dupont@club.fr")).toBe("j***@club.fr");
  });
});
