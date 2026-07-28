import { headers } from "next/headers";

/** Origine publique du site — `NEXT_PUBLIC_SITE_URL` si définie, sinon déduite
 * de l'en-tête Host de la requête courante (utilisable dans un Server
 * Component / Server Action / lib appelée depuis l'un des deux). */
export function siteOrigin(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  const host = headers().get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";
  return `${proto}://${host}`;
}
