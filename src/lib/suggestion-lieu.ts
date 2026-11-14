import { cleNomClub } from "@/lib/geo";

export type KindSuggestionLieu = "commune" | "club" | "joueur";

export type SuggestionLieu = {
  kind: KindSuggestionLieu;
  id: string | null;
  libelle: string;
  /** Club ou commune, pour distinguer deux joueurs homonymes. */
  detail?: string | null;
};

/** Huit lignes suffisent pour une liste sous le champ. */
export const LIMITE_SUGGESTIONS_LIEU = 8;

/** « ville », « club » ou « joueur », affiché en gris à côté du nom. */
export function libelleTypeLieu(kind: KindSuggestionLieu): "ville" | "club" | "joueur" {
  if (kind === "club") return "club";
  if (kind === "joueur") return "joueur";
  return "ville";
}

/**
 * Début du nom d'abord, puis début d'un mot (« cr » dans « TC Croix »),
 * puis le reste. À rang égal, la ville passe avant le club.
 */
export function ordonnerSuggestionsLieu(prefixe: string, lignes: readonly SuggestionLieu[]): SuggestionLieu[] {
  const p = cleNomClub(prefixe);
  function rang(libelle: string): number {
    const nom = cleNomClub(libelle);
    if (p && nom.startsWith(p)) return 0;
    if (p && (nom.includes(` ${p}`) || nom.includes(`-${p}`))) return 1;
    return 2;
  }
  return [...lignes]
    .sort((a, b) => {
      const parRang = rang(a.libelle) - rang(b.libelle);
      if (parRang !== 0) return parRang;
      if (a.kind !== b.kind) return a.kind === "commune" ? -1 : 1;
      return a.libelle.localeCompare(b.libelle, "fr");
    })
    .slice(0, LIMITE_SUGGESTIONS_LIEU);
}

/**
 * Prénom puis nom, ou nom puis prénom. « dupont » et « dupont jean »
 * remontent « Jean Dupont » avant un nom qui contient seulement ces lettres.
 */
export function ordonnerSuggestionsJoueur(prefixe: string, lignes: readonly SuggestionLieu[]): SuggestionLieu[] {
  const p = cleNomClub(prefixe);
  function score(valeur: string): number {
    if (!p) return 3;
    if (valeur.startsWith(p)) return 0;
    if (valeur.includes(` ${p}`) || valeur.includes(`-${p}`)) return 1;
    if (valeur.includes(p)) return 2;
    return 3;
  }
  function rang(libelle: string): number {
    const nom = cleNomClub(libelle);
    const morceaux = nom.split(" ").filter(Boolean);
    const inverse = morceaux.length > 1 ? [...morceaux].reverse().join(" ") : nom;
    return Math.min(score(nom), score(inverse));
  }
  return [...lignes]
    .sort((a, b) => {
      const parRang = rang(a.libelle) - rang(b.libelle);
      if (parRang !== 0) return parRang;
      const parNom = a.libelle.localeCompare(b.libelle, "fr");
      if (parNom !== 0) return parNom;
      return (a.id ?? "").localeCompare(b.id ?? "");
    })
    .slice(0, LIMITE_SUGGESTIONS_LIEU);
}
