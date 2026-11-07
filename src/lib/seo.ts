/**
 * Constantes et helpers partagés par toutes les metadata Next (layout, pages,
 * sitemap, robots, images Open Graph).
 *
 * Volontairement distinct de `siteOrigin()` (src/lib/site.ts) : celui-ci lit
 * l'en-tête Host via `headers()`, ce qui forcerait `sitemap.ts` / `robots.ts`
 * en rendu dynamique. Ici on ne dépend que de variables d'environnement, donc
 * ces routes restent statiques (et cachables).
 */

/**
 * Origine publique canonique du site.
 * `openranking.fr` répond en 308 vers `www` : le canonical, le sitemap et les
 * données structurées doivent nommer l'URL qui répond en 200.
 */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.openranking.fr";

export const SITE_NAME = "Openranking";

/**
 * Seule la production doit être indexable : préprod et previews Vercel sont
 * derrière le SSO Vercel, mais on pose quand même un `noindex` explicite
 * plutôt que de compter sur cette protection. Même condition que le badge
 * PRÉPROD du layout.
 */
export const IS_INDEXABLE = process.env.VERCEL_ENV === "production";

/** URL absolue à partir d'un chemin applicatif ("/classement"). */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}

/**
 * Bloc canonical + og:url d'une page, à étaler dans son `metadata`.
 *
 * Indispensable page par page : `alternates.canonical` déclaré dans le layout
 * racine serait HÉRITÉ tel quel par toutes les pages filles (Next ne le
 * recalcule pas à partir de l'URL courante), qui se déclareraient alors toutes
 * comme des copies de l'accueil — c'est-à-dire pire que pas de canonical du
 * tout. Le layout n'en déclare donc aucun.
 */
export function canonique(path: string) {
  return {
    alternates: { canonical: path },
    openGraph: { url: absoluteUrl(path) },
  };
}
