/**
 * Décisions pures de la carte joueur (fermeture, placement). Isolées du
 * composant pour verrouiller le cas mobile : le clavier virtuel fait
 * défiler la page en donnant le focus au message, et ce scroll fermait
 * la carte avant que le joueur puisse écrire.
 */

/** Scroll parasite émis par le navigateur juste après l'ouverture (tap mobile). */
export const DELAI_SCROLL_OUVERTURE_MS = 400;

/**
 * Fenêtre après un appui dans la carte. Le clavier peut faire défiler la
 * page avant que le champ ait réellement le focus.
 */
export const DELAI_SCROLL_APRES_POINTEUR_MS = 1200;

export function scrollDoitGarderLaCarte(opts: {
  scrollDansCarte: boolean;
  depuisOuvertureMs: number;
  focusDansCarte: boolean;
  depuisPointeurDansCarteMs: number | null;
}): boolean {
  if (opts.scrollDansCarte) return true;
  if (opts.depuisOuvertureMs < DELAI_SCROLL_OUVERTURE_MS) return true;
  if (opts.focusDansCarte) return true;
  if (
    opts.depuisPointeurDansCarteMs !== null &&
    opts.depuisPointeurDansCarteMs < DELAI_SCROLL_APRES_POINTEUR_MS
  ) {
    return true;
  }
  return false;
}

/**
 * Ferme sur un appui vraiment extérieur. Un composant de la carte, le nom
 * qui l'a ouverte, ou la fin d'un geste commencé dedans (Safari retargete
 * parfois le click hors du champ) ne ferment pas.
 */
export function clicDehorsDoitFermer(opts: {
  dansCarte: boolean;
  surDeclencheur: boolean;
  gestePartiDeLaCarte: boolean;
}): boolean {
  if (opts.dansCarte || opts.surDeclencheur || opts.gestePartiDeLaCarte) return false;
  return true;
}

/** Le point (clientX/clientY) tombe dans la boîte. (0, 0) est ignoré : iOS l'envoie sur certains clicks fantômes. */
export function pointDansBoite(
  point: { x: number; y: number } | null,
  boite: { left: number; right: number; top: number; bottom: number } | null
): boolean {
  if (!point || !boite) return false;
  if (point.x === 0 && point.y === 0) return false;
  return point.x >= boite.left && point.x <= boite.right && point.y >= boite.top && point.y <= boite.bottom;
}

export type BoiteVisible = { top: number; left: number; width: number; height: number };

/**
 * Place la carte dans le viewport visible (le clavier réduit
 * `visualViewport`, pas `window.innerHeight` sur iOS). `maxHeight` permet
 * à la carte de défiler en interne jusqu'au message.
 */
export function positionCarteJoueur(opts: {
  ancre: { top: number; bottom: number; left: number };
  viewport: BoiteVisible;
  largeur: number;
  hauteur: number;
}): { top: number; left: number; maxHeight: number } {
  const marge = 8;
  const { ancre, viewport } = opts;
  const maxHeight = Math.max(160, viewport.height - marge * 2);
  const hauteur = Math.min(Math.max(opts.hauteur, 0), maxHeight);
  const largeur = Math.min(Math.max(opts.largeur, 0), Math.max(0, viewport.width - marge * 2));
  const leftMin = viewport.left + marge;
  const leftMax = viewport.left + viewport.width - largeur - marge;
  const left = Math.min(Math.max(leftMin, ancre.left), Math.max(leftMin, leftMax));
  const haut = viewport.top + marge;
  const bas = viewport.top + viewport.height - marge;
  let top = ancre.bottom + 6;
  if (hauteur > 0 && top + hauteur > bas) {
    const auDessus = ancre.top - hauteur - 6;
    top = auDessus >= haut ? auDessus : haut;
  }
  if (hauteur > 0 && top + hauteur > bas) {
    top = Math.max(haut, bas - hauteur);
  }
  if (top < haut) top = haut;
  return { top: Math.round(top), left: Math.round(left), maxHeight: Math.round(maxHeight) };
}
