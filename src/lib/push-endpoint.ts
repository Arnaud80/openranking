/** Validation partagée des endpoints Web Push, côté inscription et côté envoi.
 * Pure et sans import serveur pour rester testable et réutilisable par les
 * Server Actions. Seuls les fournisseurs réellement utilisés sont autorisés :
 * un endpoint arbitraire ne doit jamais devenir une primitive SSRF.
 */
export const ENDPOINT_PUSH_MAX = 2000;

export function normaliserEndpointPush(valeur: string): string | null {
  if (
    !valeur ||
    valeur.length > ENDPOINT_PUSH_MAX ||
    /[\\\s\x00-\x1f\x7f]/.test(valeur) ||
    /%5c/i.test(valeur)
  ) {
    // web-push utilise le legacy url.parse : les barres obliques inverses et
    // espaces bruts ne doivent jamais créer un différentiel avec WHATWG URL.
    return null;
  }
  let url: URL;
  try {
    url = new URL(valeur);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    url.username ||
    url.password ||
    url.hash
  ) {
    return null;
  }

  const hote = url.hostname.toLowerCase();
  const chemin = url.pathname;
  const autorise =
    (hote === "fcm.googleapis.com" && chemin.startsWith("/fcm/send/")) ||
    (hote === "android.googleapis.com" && chemin.startsWith("/gcm/send/")) ||
    (hote === "updates.push.services.mozilla.com" && chemin.startsWith("/wpush/")) ||
    (hote === "web.push.apple.com" && chemin.length > 1) ||
    (hote.endsWith(".notify.windows.com") && chemin.length > 1);
  if (!autorise) return null;
  return url.toString();
}

export function endpointPushValide(valeur: string): boolean {
  return normaliserEndpointPush(valeur) !== null;
}
