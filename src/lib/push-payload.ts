const TITRE_MAX = 80;
const CORPS_MAX = 180;

/** Texte visible d'un fragment HTML d'e-mail, pour l'écran verrouillé. */
export function texteDepuisHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|li|div|h1|h2|ol|ul)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function tronquer(texte: string, max: number): string {
  const propre = texte.replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  return `${propre.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Réduit l'URL d'un bouton d'e-mail à un chemin du site. Une adresse absolue
 * ne conserve que son chemin : le service worker l'ouvre sur l'origine qui
 * a délivré la notification.
 */
export function cheminNotification(url: string): string | null {
  const coupe = url.trim();
  if (!coupe || coupe.length > 2000) return null;
  if (coupe.includes("\\") || coupe.includes("\n") || coupe.includes("\r")) return null;
  if (coupe.startsWith("/") && !coupe.startsWith("//")) return coupe;
  let parsed: URL;
  try {
    parsed = new URL(coupe);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const chemin = `${parsed.pathname}${parsed.search}`;
  if (!chemin.startsWith("/")) return null;
  return chemin;
}

export type PayloadNotification = { titre: string; corps: string; url: string };

/** Titre = objet de l'e-mail, corps = phrase courte, url = chemin du bouton. */
export function payloadNotification(sujet: string, messageHtml: string, url: string): PayloadNotification | null {
  const chemin = cheminNotification(url);
  if (!chemin) return null;
  const titre = tronquer(sujet, TITRE_MAX) || "Openranking";
  const corps = tronquer(texteDepuisHtml(messageHtml), CORPS_MAX);
  return { titre, corps, url: chemin };
}
