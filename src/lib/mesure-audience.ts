/** Mesure d'audience Vercel. Le refus vit dans ce navigateur seulement,
 * comme la dernière méthode de connexion : il n'est pas envoyé au serveur. */

export const CLE_MESURE_AUDIENCE = "openranking.mesure-audience";
const REFUS = "non";

/** Filtres publics du classement. Tout autre paramètre (jeton, `next`, `code`)
 * sort de l'adresse envoyée à Vercel. */
const PARAMETRES_PUBLICS = new Set(["page", "rayon", "ville", "club"]);

/** Adresse transmise à la mesure, ou `null` si la page ne doit pas être comptée.
 * Les jetons d'invitation (`/i/…`) ne partent pas. Le fragment non plus. */
export function urlMesuree(adresse: string): string | null {
  let url: URL;
  try {
    url = new URL(adresse);
  } catch {
    return null;
  }
  if (url.pathname === "/i" || url.pathname.startsWith("/i/")) return null;

  const conserves = new URLSearchParams();
  for (const [cle, valeur] of url.searchParams) {
    if (PARAMETRES_PUBLICS.has(cle)) conserves.append(cle, valeur);
  }
  const recherche = conserves.toString();
  return `${url.origin}${url.pathname}${recherche ? `?${recherche}` : ""}`;
}

export function mesureRefusee(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CLE_MESURE_AUDIENCE) === REFUS;
  } catch {
    return false;
  }
}

export function refuserMesure(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE_MESURE_AUDIENCE, REFUS);
  } catch {
    // Navigation privée : le refus ne peut pas être mémorisé.
  }
}

export function accepterMesure(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CLE_MESURE_AUDIENCE);
  } catch {
    // Rien à annuler si le stockage est inaccessible.
  }
}
