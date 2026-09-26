import { describe, expect, it } from "vitest";
import {
  clicDehorsDoitFermer,
  pointDansBoite,
  positionCarteJoueur,
  scrollDoitGarderLaCarte,
} from "./player-card-popover";

describe("scrollDoitGarderLaCarte", () => {
  const page = {
    scrollDansCarte: false,
    depuisOuvertureMs: 2000,
    focusDansCarte: false,
    depuisPointeurDansCarteMs: null,
  };

  it("ferme quand la page défile sans saisie", () => {
    expect(scrollDoitGarderLaCarte(page)).toBe(false);
  });

  it("garde la carte si le champ message a le focus", () => {
    expect(scrollDoitGarderLaCarte({ ...page, focusDansCarte: true })).toBe(true);
  });

  it("garde la carte juste après un appui dans la carte, avant le focus", () => {
    expect(scrollDoitGarderLaCarte({ ...page, depuisPointeurDansCarteMs: 200 })).toBe(true);
  });

  it("referme après la fenêtre du clavier si le champ n'a pas le focus", () => {
    expect(scrollDoitGarderLaCarte({ ...page, depuisPointeurDansCarteMs: 2000 })).toBe(false);
  });

  it("ignore le scroll parasite à l'ouverture et le défilement interne", () => {
    expect(scrollDoitGarderLaCarte({ ...page, depuisOuvertureMs: 100 })).toBe(true);
    expect(scrollDoitGarderLaCarte({ ...page, scrollDansCarte: true })).toBe(true);
  });
});

describe("clicDehorsDoitFermer", () => {
  it("ferme un appui vraiment extérieur", () => {
    expect(
      clicDehorsDoitFermer({
        dansCarte: false,
        surDeclencheur: false,
        gestePartiDeLaCarte: false,
      })
    ).toBe(true);
  });

  it("ne ferme pas un appui sur un composant de la carte", () => {
    expect(
      clicDehorsDoitFermer({
        dansCarte: true,
        surDeclencheur: false,
        gestePartiDeLaCarte: false,
      })
    ).toBe(false);
  });

  it("ne ferme pas le second appui sur le nom, qui ouvre la fiche", () => {
    expect(
      clicDehorsDoitFermer({
        dansCarte: false,
        surDeclencheur: true,
        gestePartiDeLaCarte: false,
      })
    ).toBe(false);
  });

  it("ignore le clic retargeté après un appui dans la carte", () => {
    expect(
      clicDehorsDoitFermer({
        dansCarte: false,
        surDeclencheur: false,
        gestePartiDeLaCarte: true,
      })
    ).toBe(false);
  });
});

describe("pointDansBoite", () => {
  const boite = { left: 10, right: 200, top: 40, bottom: 300 };

  it("reconnaît un point dans la carte", () => {
    expect(pointDansBoite({ x: 20, y: 50 }, boite)).toBe(true);
  });

  it("reconnaît un point dehors", () => {
    expect(pointDansBoite({ x: 0, y: 50 }, boite)).toBe(false);
    expect(pointDansBoite({ x: 20, y: 10 }, boite)).toBe(false);
  });

  it("ignore le point 0,0 des clicks fantômes", () => {
    expect(pointDansBoite({ x: 0, y: 0 }, { left: 0, right: 10, top: 0, bottom: 10 })).toBe(false);
  });
});

describe("positionCarteJoueur", () => {
  const viewport = { top: 0, left: 0, width: 390, height: 800 };

  it("se place sous le nom quand il reste de la place", () => {
    const pos = positionCarteJoueur({
      ancre: { top: 80, bottom: 100, left: 24 },
      viewport,
      largeur: 300,
      hauteur: 220,
    });
    expect(pos.top).toBe(106);
    expect(pos.left).toBe(24);
    expect(pos.top + 220).toBeLessThanOrEqual(viewport.height - 8);
  });

  it("reste dans l'écran quand le clavier rétrécit le viewport", () => {
    const clavier = { top: 0, left: 0, width: 390, height: 320 };
    const pos = positionCarteJoueur({
      ancre: { top: 640, bottom: 660, left: 20 },
      viewport: clavier,
      largeur: 300,
      hauteur: 480,
    });
    expect(pos.maxHeight).toBe(304);
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.top + pos.maxHeight).toBeLessThanOrEqual(clavier.height - 8);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.left + 300).toBeLessThanOrEqual(clavier.width - 8);
  });

  it("passe au-dessus du nom si le bas est trop court", () => {
    const pos = positionCarteJoueur({
      ancre: { top: 500, bottom: 520, left: 16 },
      viewport,
      largeur: 300,
      hauteur: 300,
    });
    expect(pos.top).toBe(194);
    expect(pos.top + 300).toBeLessThanOrEqual(viewport.height - 8);
  });
});
