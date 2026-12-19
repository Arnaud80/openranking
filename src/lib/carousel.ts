export const MAX_DERNIERS_MATCHS = 5;

/** Index borné d'un carrousel manuel : aucun bouclage entre les extrémités. */
export function indexCarrouselBornee(index: number, total: number, delta: number): number {
  if (total <= 0) return 0;
  return Math.min(total - 1, Math.max(0, index + delta));
}
