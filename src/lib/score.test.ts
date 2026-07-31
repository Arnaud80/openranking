import { describe, expect, it } from "vitest";
import {
  isScoreValide,
  scoreDuPointDeVue,
  scoreErreur,
  scoreErreurAbandon,
  vainqueurAbandon,
  vainqueurScore,
} from "./score";

describe("isScoreValide", () => {
  it("accepte un score à deux sets (2-0 pour le joueur A)", () => {
    expect(isScoreValide("6-4 6-3")).toBe(true);
  });

  it("accepte un score à deux sets (2-0 pour le joueur B)", () => {
    expect(isScoreValide("3-6 3-6")).toBe(true);
  });

  it("accepte un score à trois sets (2-1, sets partagés)", () => {
    expect(isScoreValide("6-4 3-6 7-5")).toBe(true);
  });

  it("accepte un score à trois sets où le joueur B l'emporte", () => {
    expect(isScoreValide("6-4 3-6 5-7")).toBe(true);
  });

  it("accepte un tie-break entre parenthèses sur un set à 7-6", () => {
    expect(isScoreValide("7-6(4) 6-3")).toBe(true);
  });

  it("accepte tous les scores de set à 6 jeux avec 2 jeux d'écart", () => {
    expect(isScoreValide("6-0 6-1")).toBe(true);
    expect(isScoreValide("6-2 6-3")).toBe(true);
    expect(isScoreValide("6-4 6-4")).toBe(true);
  });

  it("tolère les espaces superflus autour du score", () => {
    expect(isScoreValide("  6-4 6-3  ")).toBe(true);
  });

  it("refuse une chaîne vide", () => {
    expect(isScoreValide("")).toBe(false);
  });

  it("refuse un format libre non numérique", () => {
    expect(isScoreValide("j'ai gagné facile")).toBe(false);
  });

  it("refuse un séparateur de set incorrect", () => {
    expect(isScoreValide("6/4 6/3")).toBe(false);
  });

  it("refuse plus de 3 sets", () => {
    expect(isScoreValide("6-4 3-6 6-4 3-6")).toBe(false);
  });

  it("refuse un seul set (match non terminé)", () => {
    expect(isScoreValide("6-4")).toBe(false);
  });

  it("refuse un set incomplet", () => {
    expect(isScoreValide("6-4 6")).toBe(false);
  });

  it("refuse un score de set inexistant en tennis (6-5)", () => {
    expect(isScoreValide("6-5 6-3")).toBe(false);
  });

  it("refuse un set à 6-6 sans tie-break décisif", () => {
    expect(isScoreValide("6-6 6-3")).toBe(false);
  });

  it("refuse un set à 8-6", () => {
    expect(isScoreValide("8-6 6-3")).toBe(false);
  });

  it("refuse un tie-break précisé sur un set qui n'en a pas (6-4(3))", () => {
    expect(isScoreValide("6-4(3) 6-3")).toBe(false);
  });

  it("refuse un 7-6 sans le score du tie-break", () => {
    expect(isScoreValide("7-6 6-3")).toBe(false);
  });

  it("refuse un 3e set alors que les 2 premiers sont déjà gagnés par le même joueur", () => {
    expect(isScoreValide("6-4 6-3 6-2")).toBe(false);
    expect(isScoreValide("3-6 4-6 3-6")).toBe(false);
  });

  it("refuse un score où aucun des deux joueurs n'a gagné 2 sets", () => {
    expect(isScoreValide("6-4 3-6")).toBe(false);
  });
});

describe("scoreErreur", () => {
  it("renvoie null pour un score valide", () => {
    expect(scoreErreur("6-4 3-6 7-5")).toBeNull();
  });

  it("signale un set impossible plutôt qu'un message générique", () => {
    expect(scoreErreur("6-5 6-3")).toMatch(/n'est pas un score de set possible/);
  });

  it("signale un tie-break manquant", () => {
    expect(scoreErreur("7-6 6-3")).toMatch(/tie-break/);
  });

  it("signale un 3e set impossible", () => {
    expect(scoreErreur("6-4 6-3 6-2")).toMatch(/se serait arrêté après 2 sets/);
  });

  it("signale un score de 2 sets incomplet (1 partout)", () => {
    expect(scoreErreur("6-4 3-6")).toMatch(/incomplet/);
  });

  it("signale un nombre de sets incorrect", () => {
    expect(scoreErreur("6-4")).toMatch(/manque au moins un set/);
    expect(scoreErreur("6-4 3-6 6-4 3-6")).toMatch(/Trop de sets/);
  });
});

describe("vainqueurScore", () => {
  it("désigne le joueur A quand il gagne 2 sets", () => {
    expect(vainqueurScore("6-4 6-3", "A", "B")).toBe("A");
  });

  it("désigne le joueur B quand il gagne 2 sets, y compris si A l'a saisi", () => {
    // Cas central du correctif du 2026-07-29 : un joueur peut saisir son
    // propre score même s'il a perdu — le vainqueur vient du score, pas de
    // qui l'a soumis.
    expect(vainqueurScore("3-6 3-6", "A", "B")).toBe("B");
  });

  it("désigne le joueur B vainqueur en 3 sets", () => {
    expect(vainqueurScore("6-4 3-6 5-7", "A", "B")).toBe("B");
  });

  it("renvoie null pour un score invalide", () => {
    expect(vainqueurScore("6-5 6-3", "A", "B")).toBeNull();
  });
});

describe("scoreDuPointDeVue", () => {
  it("renvoie le score inchangé si le joueur est déjà en première position", () => {
    expect(scoreDuPointDeVue("6-4 3-6 7-5", true)).toBe("6-4 3-6 7-5");
  });

  it("inverse chaque set si le joueur est en seconde position", () => {
    expect(scoreDuPointDeVue("6-4 3-6 7-5", false)).toBe("4-6 6-3 5-7");
  });

  it("préserve le score du tie-break entre parenthèses en inversant", () => {
    expect(scoreDuPointDeVue("7-6(4) 6-3", false)).toBe("6-7(4) 3-6");
  });

  it("est réversible (aller-retour = identité)", () => {
    const original = "6-4 3-6 7-6(5)";
    expect(scoreDuPointDeVue(scoreDuPointDeVue(original, false), false)).toBe(original);
  });
});

describe("scoreErreurAbandon", () => {
  it("accepte un score incomplet (match interrompu)", () => {
    expect(scoreErreurAbandon("6-2 2-0")).toBeNull();
  });

  it("accepte un score partiel d'un seul set", () => {
    expect(scoreErreurAbandon("3-2")).toBeNull();
  });

  it("refuse un score vide", () => {
    expect(scoreErreurAbandon("")).toMatch(/Indiquez le score/);
  });

  it("refuse un format libre non numérique", () => {
    expect(scoreErreurAbandon("blessure au genou")).toMatch(/n'est pas un score de set valide/);
  });
});

describe("vainqueurAbandon", () => {
  it("désigne l'autre joueur que celui qui a abandonné", () => {
    expect(vainqueurAbandon("A", "A", "B")).toBe("B");
    expect(vainqueurAbandon("B", "A", "B")).toBe("A");
  });
});
