import { cleNomClub } from "@/lib/geo";

export type KindSuggestionLieu = "commune" | "club";

export type SuggestionLieu = {
  kind: KindSuggestionLieu;
  id: string | null;
  libelle: string;
};

/** Huit lignes suffisent pour une liste sous le champ. */
export const LIMITE_SUGGESTIONS_LIEU = 8;

/** « ville » ou « club », affiché en gris à côté du nom. */
export function libelleTypeLieu(kind: KindSuggestionLieu): "ville" | "club" {
  return kind === "club" ? "club" : "ville";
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
