import { describe, expect, it } from "vitest";
import {
  canoniserScore,
  ecartSetPoule,
  isScoreValide,
  scoreCompteTroisSets,
  scoreDuPointDeVue,
  scoreErreur,
  scoreErreurAbandon,
  vainqueurAbandon,
  vainqueurScore,
} from "./score";

const SUPER_TIE_BREAK = "deux_sets_gagnants_super_tie_break" as const;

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

  it("accepte un tie-break entre parenthèses sur un set à 7-6 (tolérance rétrocompatible, plus requis)", () => {
    expect(isScoreValide("7-6(4) 6-3")).toBe(true);
  });

  it("accepte un 7-6 sans le score du tie-break (nouveau comportement par défaut)", () => {
    expect(isScoreValide("7-6 6-3")).toBe(true);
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

  it("accepte une barre à la place du tiret, y compris mélangée", () => {
    expect(isScoreValide("6/4 6/3")).toBe(true);
    expect(isScoreValide("6/4 3-6 7/5")).toBe(true);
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

  it("un 7-6 sans score de tie-break est valide", () => {
    expect(scoreErreur("7-6 6-3")).toBeNull();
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

  it("refuse les scores impossibles et les enchaînements de sets", () => {
    expect(scoreErreurAbandon("0-0")).toMatch(/0-0/);
    expect(scoreErreurAbandon("99-99")).toMatch(/pas un score de set possible/);
    expect(scoreErreurAbandon("6-2 2-0 3-1 4-2")).toMatch(/Trop de sets/);
    expect(scoreErreurAbandon("3-2 6-4")).toMatch(/doit être terminé/);
    expect(scoreErreurAbandon("6-2 6-3 4-2")).toMatch(/se serait terminé/);
    expect(scoreErreurAbandon("6-2 3-6 99-99", "deux_sets_gagnants_super_tie_break")).toMatch(/plausible/);
  });

  it("accepte un troisième set seulement après des sets partagés", () => {
    expect(scoreErreurAbandon("6-2 3-6 4-2")).toBeNull();
    expect(scoreErreurAbandon("6-2 3-6 4-2", "deux_sets_gagnants_super_tie_break")).toBeNull();
  });
});

describe("vainqueurAbandon", () => {
  it("désigne l'autre joueur que celui qui a abandonné", () => {
    expect(vainqueurAbandon("A", "A", "B")).toBe("B");
    expect(vainqueurAbandon("B", "A", "B")).toBe("A");
  });

  it("refuse un abandonnant qui n'appartient pas au match", () => {
    expect(vainqueurAbandon("X", "A", "B")).toBeNull();
    expect(vainqueurAbandon("A", "A", "A")).toBeNull();
  });
});

describe("scoreErreur — format super tie-break", () => {
  it("accepte un 3e set en super tie-break (10 points, 2 d'écart)", () => {
    expect(scoreErreur("6-4 3-6 10-6", SUPER_TIE_BREAK)).toBeNull();
    expect(scoreErreur("6-4 3-6 10-8", SUPER_TIE_BREAK)).toBeNull();
    expect(scoreErreur("6-4 3-6 12-10", SUPER_TIE_BREAK)).toBeNull();
  });

  it("refuse un super tie-break sous 10 points", () => {
    expect(scoreErreur("6-4 3-6 9-7", SUPER_TIE_BREAK)).toMatch(/super tie-break possible/);
  });

  it("refuse un super tie-break à moins de 2 points d'écart", () => {
    expect(scoreErreur("6-4 3-6 10-9", SUPER_TIE_BREAK)).toMatch(/super tie-break possible/);
  });

  it("refuse des parenthèses sur le super tie-break", () => {
    expect(scoreErreur("6-4 3-6 10-8(4)", SUPER_TIE_BREAK)).toMatch(/sans parenthèses/);
  });

  it("n'affecte pas la validation des 2 premiers sets (toujours des sets classiques)", () => {
    expect(scoreErreur("6-5 3-6 10-6", SUPER_TIE_BREAK)).toMatch(/n'est pas un score de set possible/);
  });

  it("n'affecte pas un score en 2 sets (pas de 3e set à départager)", () => {
    expect(scoreErreur("6-4 6-3", SUPER_TIE_BREAK)).toBeNull();
  });

  it("le format par défaut refuse un 3e set écrit en points façon super tie-break", () => {
    expect(scoreErreur("6-4 3-6 10-6")).toMatch(/super tie-break/);
    expect(scoreErreur("6/4 3/6 10/8")).toMatch(/super tie-break/);
  });

  it("canonise la barre en tiret avant de stocker ou d'inverser", () => {
    expect(canoniserScore("  6/4  3/6 10/8 ")).toBe("6-4 3-6 10-8");
    expect(scoreDuPointDeVue("6/4 3/6", false)).toBe("4-6 6-3");
    expect(scoreCompteTroisSets("6/4 6/3")).toBe(false);
    expect(scoreCompteTroisSets("6/4 3-6 10/8")).toBe(true);
    expect(scoreErreurAbandon("6/2 2/0")).toBeNull();
    expect(scoreErreur("6/4 3/6 10/8", SUPER_TIE_BREAK)).toBeNull();
  });

  it("compte un super tie-break comme 1 set et 1 jeu dans une poule", () => {
    expect(ecartSetPoule(6, 4)).toEqual({ sets: 1, jeux: 2 });
    expect(ecartSetPoule(6, 7)).toEqual({ sets: -1, jeux: -1 });
    expect(ecartSetPoule(10, 0)).toEqual({ sets: 1, jeux: 1 });
    expect(ecartSetPoule(8, 10)).toEqual({ sets: -1, jeux: -1 });
    expect(ecartSetPoule(7, 6)).toEqual({ sets: 1, jeux: 1 });
  });
});

describe("vainqueurScore — format super tie-break", () => {
  it("désigne le vainqueur à partir d'un 3e set en super tie-break", () => {
    expect(vainqueurScore("6-4 3-6 10-6", "A", "B", SUPER_TIE_BREAK)).toBe("A");
    expect(vainqueurScore("3-6 6-4 8-10", "A", "B", SUPER_TIE_BREAK)).toBe("B");
  });

  it("renvoie null pour un super tie-break invalide même si formatJeu est précisé", () => {
    expect(vainqueurScore("6-4 3-6 9-7", "A", "B", SUPER_TIE_BREAK)).toBeNull();
  });

  it("un score valide en super tie-break est rejeté par le format par défaut", () => {
    expect(vainqueurScore("6-4 3-6 10-6", "A", "B")).toBeNull();
  });
});
