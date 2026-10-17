import { describe, expect, it } from "vitest";
import {
  facebookLiens,
  initiales,
  libelleContact,
  libelleDelaiRestant,
  nomAffiche,
  normaliserNomPersonne,
  normaliserPseudoFacebook,
  resultatBadge,
} from "./format";

describe("nomAffiche", () => {
  it("retourne « Joueur » pour un utilisateur inconnu", () => {
    expect(nomAffiche(null)).toBe("Joueur");
    expect(nomAffiche(undefined)).toBe("Joueur");
  });

  it("retourne « Joueur supprimé » pour un compte anonymisé, même si prenom et nom sont renseignés", () => {
    expect(nomAffiche({ is_deleted: true, prenom: "Jean", nom: "Dupont" })).toBe("Joueur supprimé");
  });

  it("retourne « Prénom Nom » quand les deux sont connus", () => {
    expect(nomAffiche({ prenom: "Jean", nom: "Dupont" })).toBe("Jean Dupont");
  });

  it("retourne « Joueur » tant que le prénom ou le nom manque", () => {
    expect(nomAffiche({ prenom: "Jean", nom: null })).toBe("Joueur");
    expect(nomAffiche({ prenom: null, nom: null })).toBe("Joueur");
    expect(nomAffiche({ prenom: "  ", nom: "Dupont" })).toBe("Joueur");
  });
});

describe("normaliserNomPersonne", () => {
  it("accepte un prénom composé", () => {
    expect(normaliserNomPersonne("  Jean-Luc  ", "prénom")).toEqual({ ok: true, valeur: "Jean-Luc" });
    expect(normaliserNomPersonne("D'Artagnan", "nom")).toEqual({ ok: true, valeur: "D'Artagnan" });
    expect(normaliserNomPersonne("De La Fontaine", "nom")).toEqual({ ok: true, valeur: "De La Fontaine" });
  });

  it("refuse le vide, un email et un caractère hors lettres", () => {
    expect(normaliserNomPersonne("  ", "prénom")).toEqual({ ok: false, erreur: "Le prénom est obligatoire." });
    expect(normaliserNomPersonne("A", "nom").ok).toBe(false);
    expect(normaliserNomPersonne("jean@dupont.fr", "nom").ok).toBe(false);
    expect(normaliserNomPersonne("jean_dupont", "nom").ok).toBe(false);
  });
});

describe("initiales", () => {
  it("prend la première lettre de deux mots", () => {
    expect(initiales("Jean Dupont")).toBe("JD");
  });

  it("prend les deux premières lettres d'un seul mot", () => {
    expect(initiales("jean")).toBe("JE");
  });

  it("retourne ? pour une valeur vide", () => {
    expect(initiales(null)).toBe("?");
    expect(initiales(undefined)).toBe("?");
  });
});

describe("resultatBadge", () => {
  it("V pour une victoire normale", () => {
    expect(resultatBadge(true, false)).toBe("V");
  });

  it("D pour une défaite normale", () => {
    expect(resultatBadge(false, false)).toBe("D");
  });

  it("Va pour une victoire par abandon", () => {
    expect(resultatBadge(true, true)).toBe("Va");
  });

  it("Da pour une défaite par abandon", () => {
    expect(resultatBadge(false, true)).toBe("Da");
  });
});

describe("libelleContact", () => {
  it("retourne null si aucun moyen préféré n'est déclaré", () => {
    expect(libelleContact({ contact_prefere: null })).toBeNull();
    expect(libelleContact(null)).toBeNull();
  });

  it("retourne null si le champ pointé par contact_prefere est vide", () => {
    expect(libelleContact({ contact_prefere: "whatsapp", whatsapp: null })).toBeNull();
  });

  it("formate le moyen de contact préféré avec sa valeur", () => {
    expect(libelleContact({ contact_prefere: "telephone", telephone: "0612345678" })).toBe("📞 0612345678");
  });

  it("gère le cas facebook", () => {
    expect(libelleContact({ contact_prefere: "facebook", facebook: "jean.dupont" })).toBe(
      "👤 Facebook : jean.dupont"
    );
  });
});

describe("normaliserPseudoFacebook", () => {
  it("retourne null pour une valeur vide", () => {
    expect(normaliserPseudoFacebook("")).toBeNull();
    expect(normaliserPseudoFacebook("   ")).toBeNull();
  });

  it("laisse un pseudo nu inchangé", () => {
    expect(normaliserPseudoFacebook("arnaud.duhamel")).toBe("arnaud.duhamel");
  });

  it("extrait le pseudo d'une URL complète", () => {
    expect(normaliserPseudoFacebook("https://www.facebook.com/arnaud.duhamel")).toBe("arnaud.duhamel");
    expect(normaliserPseudoFacebook("https://facebook.com/arnaud.duhamel/")).toBe("arnaud.duhamel");
    expect(normaliserPseudoFacebook("http://facebook.com/arnaud.duhamel")).toBe("arnaud.duhamel");
  });

  it("retire les paramètres de requête et ancres", () => {
    expect(normaliserPseudoFacebook("https://www.facebook.com/arnaud.duhamel?ref=share")).toBe("arnaud.duhamel");
    expect(normaliserPseudoFacebook("arnaud.duhamel#bio")).toBe("arnaud.duhamel");
  });
});

describe("facebookLiens", () => {
  it("retourne null si aucun pseudo n'est fourni", () => {
    expect(facebookLiens(null)).toBeNull();
    expect(facebookLiens(undefined)).toBeNull();
    expect(facebookLiens("")).toBeNull();
  });

  it("construit les liens Messenger et profil à partir du pseudo", () => {
    expect(facebookLiens("arnaud.duhamel")).toEqual({
      messenger: "https://m.me/arnaud.duhamel",
      profil: "https://facebook.com/arnaud.duhamel",
    });
  });
});

describe("libelleDelaiRestant", () => {
  it("affiche des heures en dessous de 48 h", () => {
    const dans12h = new Date(Date.now() + 12 * 3_600_000).toISOString();
    expect(libelleDelaiRestant(dans12h)).toMatch(/^\d+ h$/);
  });

  it("affiche des jours à partir de 48 h", () => {
    const dans5j = new Date(Date.now() + 5 * 24 * 3_600_000).toISOString();
    expect(libelleDelaiRestant(dans5j)).toMatch(/^\d+ j$/);
  });
});
