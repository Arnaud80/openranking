/**
 * Hôtes d'où proviennent les photos de profil, source unique partagée entre
 * `next.config.mjs` (images.remotePatterns) et `src/components/avatar.tsx`
 * (choix entre next/image et un <img> brut).
 *
 * Fichier volontairement en .mjs plutôt qu'en .ts : `next.config.mjs` ne peut
 * pas importer de TypeScript, et dupliquer la liste des deux côtés la ferait
 * fatalement diverger — une photo servie depuis un hôte absent de
 * remotePatterns fait échouer next/image (image cassée, pas de dégradation).
 *
 * Les hôtes Supabase sont lus depuis les variables d'environnement
 * `SUPABASE_IMAGE_HOSTS` (liste séparée par des virgules) pour ne pas exposer
 * les refs de projet dans le code source public. En leur absence, aucun hôte
 * Supabase n'est autorisé (comportement sûr par défaut).
 *
 * Origines possibles :
 * - Supabase Storage (bucket `avatars`) — hôtes épinglés explicitement via
 *   `SUPABASE_IMAGE_HOSTS`. Un joker `**.supabase.co` couvrait TOUT projet
 *   Supabase du net : n'importe qui pouvait déposer une image dans un bucket
 *   public de son propre projet et la faire optimiser/mettre en cache par
 *   notre optimiseur (proxy d'images ouvert, faille M4) ;
 * - Google (identité OAuth) ;
 * - Facebook (identité OAuth) — les CDN fbcdn ont des noms d'hôtes variables
 *   par région, d'où le joker là (domaine Meta, non arbitraire) ;
 * - X (identité OAuth) — photos de profil sur pbs.twimg.com, image par défaut
 *   parfois sur abs.twimg.com. Hôtes fixes, pas de joker.
 */

/** Construit la liste des hôtes Supabase depuis la variable d'environnement. */
function hotesSupabase() {
  const brut = process.env.SUPABASE_IMAGE_HOSTS ?? "";
  return brut
    .split(",")
    .map((h) => h.trim())
    .filter((h) => h.length > 0 && h.endsWith(".supabase.co"))
    .map((hostname) => ({
      protocol: "https",
      hostname,
      pathname: "/storage/v1/object/public/**",
    }));
}

export const HOTES_IMAGES_DISTANTES = [
  ...hotesSupabase(),
  { protocol: "https", hostname: "lh3.googleusercontent.com" },
  { protocol: "https", hostname: "platform-lookaside.fbsbx.com" },
  { protocol: "https", hostname: "**.fbcdn.net" },
  { protocol: "https", hostname: "pbs.twimg.com" },
  { protocol: "https", hostname: "abs.twimg.com" },
];

/** `**.exemple.fr` correspond à `a.exemple.fr` comme à `a.b.exemple.fr`. */
function hostnameCorrespond(motif, hostname) {
  if (!motif.startsWith("**.")) return motif === hostname;
  const suffixe = motif.slice(2); // ".exemple.fr"
  return hostname.endsWith(suffixe);
}

/** `/prefixe/**` correspond à tout chemin commençant par `/prefixe/`. */
function pathnameCorrespond(motif, pathname) {
  if (motif === undefined) return true;
  if (!motif.endsWith("/**")) return motif === pathname;
  return pathname.startsWith(motif.slice(0, -2));
}

/**
 * L'URL peut-elle passer par next/image ? Sinon on retombe sur un <img> brut :
 * une photo issue d'un hôte inattendu doit rester affichée, pas disparaître.
 *
 * Le chemin est vérifié autant que l'hôte, pour coller exactement à ce que
 * `remotePatterns` accepte : une URL que ce helper laisserait passer mais que
 * Next refuserait donnerait une image cassée plutôt qu'un repli.
 */
export function hoteOptimisable(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return HOTES_IMAGES_DISTANTES.some(
    (h) =>
      `${h.protocol}:` === u.protocol &&
      hostnameCorrespond(h.hostname, u.hostname) &&
      pathnameCorrespond(h.pathname, u.pathname)
  );
}
