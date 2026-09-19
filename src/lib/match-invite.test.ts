import { describe, expect, it } from "vitest";
import {
  ADVERSAIRE_INVITE_ID,
  idInviteOuAuteur,
  normaliserScoreInvite,
  scoreInviteAffiche,
} from "./match-invite";

const AUTEUR = "11111111-1111-1111-1111-111111111111";
const ADVERSAIRE = "22222222-2222-2222-2222-222222222222";

describe("normaliserScoreInvite", () => {
  it("stocke en A-premier quand l'auteur gagne (score saisi vainqueur-perdant)", () => {
    const r = normaliserScoreInvite({
      auteurId: AUTEUR,
      score: "6-4 6-2",
      vainqueurDeclare: AUTEUR,
    });
    expect(r.scoreStocke).toBe("6-4 6-2");
    expect(r.vainqueurEstAuteur).toBe(true);
    expect(r.abandonPar).toBeNull();
  });

  it("inverse le score quand l'invité gagne, pour stocker A = joueur1", () => {
    const r = normaliserScoreInvite({
      auteurId: AUTEUR,
      score: "6-4 6-2",
      vainqueurDeclare: ADVERSAIRE_INVITE_ID,
    });
    expect(r.scoreStocke).toBe("4-6 2-6");
    expect(r.vainqueurEstAuteur).toBe(false);
    expect(scoreInviteAffiche(r.scoreStocke, r.vainqueurEstAuteur)).toBe("6-4 6-2");
  });

  it("rejette un score qui ne correspond pas au vainqueur déclaré", () => {
    expect(() =>
      normaliserScoreInvite({
        auteurId: AUTEUR,
        score: "6-4 6-2",
        vainqueurDeclare: ADVERSAIRE_INVITE_ID,
        // 6-4 6-2 est une victoire du premier nommé = l'invité dans
        // l'ordre de saisie, donc ça matche — on prend un score de défaite.
      })
    ).not.toThrow();
    expect(() =>
      normaliserScoreInvite({
        auteurId: AUTEUR,
        score: "4-6 2-6",
        vainqueurDeclare: AUTEUR,
      })
    ).toThrow(/ne correspond pas/);
  });

  it("enregistre un abandon de l'invité (l'auteur gagne)", () => {
    const r = normaliserScoreInvite({
      auteurId: AUTEUR,
      score: "6-2 2-0",
      vainqueurDeclare: null,
      abandonParId: ADVERSAIRE_INVITE_ID,
    });
    expect(r.vainqueurEstAuteur).toBe(true);
    expect(r.abandonPar).toBe("invite");
    expect(r.scoreStocke).toBe("6-2 2-0");
  });

  it("enregistre un abandon de l'auteur et inverse le score", () => {
    const r = normaliserScoreInvite({
      auteurId: AUTEUR,
      score: "6-2 2-0",
      vainqueurDeclare: null,
      abandonParId: AUTEUR,
    });
    expect(r.vainqueurEstAuteur).toBe(false);
    expect(r.abandonPar).toBe("auteur");
    expect(r.scoreStocke).toBe("2-6 0-2");
  });

  it("refuse un score complet associé à un abandon", () => {
    expect(() =>
      normaliserScoreInvite({
        auteurId: AUTEUR,
        score: "6-4 6-2",
        vainqueurDeclare: null,
        abandonParId: ADVERSAIRE_INVITE_ID,
      })
    ).toThrow(/abandon/);
  });
});

describe("idInviteOuAuteur", () => {
  it("remplace la sentinelle par l'id réel de B", () => {
    expect(idInviteOuAuteur(ADVERSAIRE_INVITE_ID, AUTEUR, ADVERSAIRE)).toBe(ADVERSAIRE);
    expect(idInviteOuAuteur(AUTEUR, AUTEUR, ADVERSAIRE)).toBe(AUTEUR);
    expect(idInviteOuAuteur(null, AUTEUR, ADVERSAIRE)).toBeNull();
  });
});
