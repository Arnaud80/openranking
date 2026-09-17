import type { MetadataRoute } from "next";
import { absoluteUrl, IS_INDEXABLE, SITE_URL } from "@/lib/seo";

/**
 * /robots.txt — hors production (préprod, previews Vercel) on interdit tout,
 * en complément du `noindex` posé dans les metadata du layout.
 */
export default function robots(): MetadataRoute.Robots {
  if (!IS_INDEXABLE) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Pages sans valeur pour un moteur : réservées à un utilisateur
        // connecté, ou purement transactionnelles. Elles portent aussi un
        // `robots: noindex` dans leurs metadata — le disallow ici sert
        // surtout à ne pas y gaspiller de budget de crawl.
        disallow: [
          "/api/",
          "/auth/",
          "/challenges",
          "/compte-supprime",
          "/login",
          "/profile",
          "/tournaments/join/",
          "/tournaments/new",
          "/i/",
        ],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: SITE_URL,
  };
}
