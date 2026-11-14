import type { RayonKm } from "@/lib/geo";

/** Pages qui affichent le classement filtrable. */
export type PageClassement = "/" | "/classement" | "/challenges/new";

const UUID_CLUB =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Carte « Classement national » de l'accueil : assez courte pour laisser la place aux autres cartes. */
export const TAILLE_PAGE_ACCUEIL = 10;

/** Commune choisie dans les suggestions. Le code postal n'y figure pas. */
export function lireVille(raw: string | undefined | null): string | null {
  if (raw == null) return null;
  const v = raw.trim().replace(/\s+/g, " ");
  if (v.length < 1 || v.length > 120) return null;
  if (/[\u0000-\u001f]/.test(v)) return null;
  return v;
}

/** Identifiant de club dans l'URL. Une valeur illisible est ignorée. */
export function lireClubId(raw: string | undefined | null): string | null {
  if (raw == null) return null;
  const v = raw.trim();
  return UUID_CLUB.test(v) ? v : null;
}

/** Joueur choisi dans les suggestions. Même forme qu'un identifiant de club. */
export function lireJoueurId(raw: string | undefined | null): string | null {
  return lireClubId(raw);
}

/**
 * Le joueur choisi prime : « Classement de Camille Martin », avec son
 * numéro national. Sinon le rayon : « Classement dans un rayon de x km ».
 * Une ville ou un club : « Classement de » suivi du nom choisi.
 * Sans filtre : le classement national.
 */
export function titreListeClassement(args: {
  rayon: RayonKm | null;
  ville: string | null;
  clubNom: string | null;
  joueurNom?: string | null;
}): string {
  if (args.joueurNom) return `Classement de ${args.joueurNom}`;
  if (args.rayon != null) return `Classement dans un rayon de ${args.rayon} km`;
  if (args.clubNom && args.ville) return `Classement de ${args.clubNom} à ${args.ville}`;
  if (args.ville) return `Classement de ${args.ville}`;
  if (args.clubNom) return `Classement de ${args.clubNom}`;
  return "Classement national";
}

/**
 * Décalage dans une liste déjà ordonnée comme le classement national.
 * Sans `page`, le joueur connecté (index 0 = premier de la liste) est centré.
 * Absent de la liste : la page 1.
 */
export function offsetDansListe(
  index: number,
  page: number | null,
  taille: number,
  total: number
): number {
  if (page == null && index >= 0) return offsetCentre(index + 1, taille, total);
  const demandee = page == null ? 1 : page;
  return (Math.max(demandee, 1) - 1) * taille;
}

/**
 * `?page=` explicite : entier ≥ 1, borné. Absent ou vide → `null`, pour que
 * la vue par défaut puisse centrer le joueur connecté. Une valeur illisible
 * retombe sur la page 1.
 */
export function lirePage(raw: string | undefined): number | null {
  if (raw == null || raw === "") return null;
  if (!/^[1-9]\d{0,4}$/.test(raw)) return 1;
  return Number(raw);
}

/**
 * Décalage de fenêtre qui place `rang` (1 = premier) au milieu de la page.
 * Sans `total`, le décalage n'est pas encore borné par la fin du classement.
 * Près du début ou de la fin, le joueur se rapproche du bord : on n'affiche
 * pas de lignes vides pour forcer le centre.
 */
export function offsetCentre(rang: number, taille: number, total?: number): number {
  if (rang < 1 || taille < 1) return 0;
  const demi = Math.floor((taille - 1) / 2);
  const brut = Math.max(0, rang - 1 - demi);
  if (total == null) return brut;
  if (total < 1) return 0;
  return Math.min(Math.max(0, total - taille), brut);
}

/** Page numérotée qui précède la fenêtre, ou null au début du classement. */
export function pagePrecedente(offset: number, taille: number): number | null {
  if (offset <= 0 || taille <= 0) return null;
  return Math.floor((offset - 1) / taille) + 1;
}

/** Page numérotée qui suit la dernière ligne affichée, ou null à la fin. */
export function pageSuivante(offset: number, taille: number, total: number): number | null {
  if (taille <= 0 || total <= 0) return null;
  const dernierIndex = Math.min(offset + taille, total) - 1;
  if (dernierIndex < 0) return null;
  const suivante = Math.floor(dernierIndex / taille) + 2;
  if ((suivante - 1) * taille >= total) return null;
  return suivante;
}

export function nbPages(total: number, taille: number): number {
  if (total <= 0 || taille <= 0) return 1;
  return Math.ceil(total / taille);
}

/** Sous-ensemble déjà chargé (liste « autour de moi », plafonnée à 100). */
export function tranche<T>(lignes: readonly T[], page: number, taille: number): T[] {
  const debut = (Math.max(page, 1) - 1) * taille;
  return lignes.slice(debut, debut + taille);
}

/**
 * Numéros affichés : toutes les pages jusqu'à 7, sinon la première, la
 * dernière, et la page courante avec ses voisines. Les trous deviennent « … ».
 */
export function pagesAffichees(page: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const gardes = [1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages);
  const ordonnes = [...new Set(gardes)].sort((a, b) => a - b);
  const sortie: (number | "…")[] = [];
  for (let i = 0; i < ordonnes.length; i++) {
    if (i > 0 && ordonnes[i] - ordonnes[i - 1] > 1) sortie.push("…");
    sortie.push(ordonnes[i]);
  }
  return sortie;
}

/**
 * Page 1 sans `rayon` n'ajoute pas de query string, sauf si la vue sans
 * `page` est réservée au centrage du joueur connecté (`pageUneExplicite`).
 */
export function hrefClassement(
  base: PageClassement,
  page: number,
  rayon: RayonKm | null,
  options?: { pageUneExplicite?: boolean; ville?: string | null; club?: string | null; joueur?: string | null }
): string {
  const params = new URLSearchParams();
  if (options?.joueur) {
    params.set("joueur", options.joueur);
  } else {
    if (rayon != null) params.set("rayon", String(rayon));
    if (options?.ville) params.set("ville", options.ville);
    if (options?.club) params.set("club", options.club);
  }
  if (page > 1 || (page === 1 && options?.pageUneExplicite)) params.set("page", String(page));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}
