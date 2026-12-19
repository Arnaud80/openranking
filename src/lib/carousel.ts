/** Index suivant d'un carrousel, avec bouclage dans les deux sens. */
export function indexCarrouselDecale(index: number, total: number, delta: number): number {
  if (total <= 0) return 0;
  return ((index + delta) % total + total) % total;
}
