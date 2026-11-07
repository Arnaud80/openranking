import { headers } from "next/headers";
import { SITE_URL } from "@/lib/seo";

/** Origine publique du site — `NEXT_PUBLIC_SITE_URL` si définie, sinon déduite
 * de l'en-tête Host de la requête courante (utilisable dans un Server
 * Component / Server Action / lib appelée depuis l'un des deux).
 *
 * En production, l'en-tête Host n'est PAS une source de confiance (il peut être
 * usurpé, et cette origine sert à construire les liens des emails sortants —
 * faille L6). On exige donc `NEXT_PUBLIC_SITE_URL` en production et on retombe
 * sur le domaine canonique connu plutôt que sur le Host si elle manque. En
 * dehors de la production (préprod/local), le Host reste pratique. */
export async function siteOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_ENV === "production") {
    console.error("[site] NEXT_PUBLIC_SITE_URL manquante en production — repli sur le domaine canonique.");
    return SITE_URL;
  }
  const host = (await headers()).get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";
  return `${proto}://${host}`;
}
