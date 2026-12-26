/**
 * Valide une destination de redirection post-connexion (`?next=`) : seul un
 * chemin interne absolu est accepté. Empêche l'open redirect (faille M1) —
 * `?next=https://evil.com`, `?next=//evil.com` ou `?next=@evil.com` renverraient
 * l'utilisateur fraîchement authentifié vers un site tiers depuis un domaine de
 * confiance (phishing). Renvoie toujours un chemin commençant par un seul `/`,
 * `"/"` par défaut.
 *
 * Pur (aucun accès à next/headers) pour être importable côté client (login) comme
 * côté serveur (auth/callback).
 */
export function cheminInterneSur(next: string | null | undefined): string {
  if (!next) return "/";
  // Doit commencer par un seul `/` (chemin absolu interne), jamais `//` ni `/\`
  // (interprétés comme des URLs protocol-relative vers un autre hôte), et ne
  // doit pas contenir de `\` ni de saut de ligne.
  if (!next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next.includes("\\") || /[\r\n]/.test(next)) return "/";
  // Rejette une éventuelle forme absolue déguisée (ex. via un caractère de
  // contrôle) en revérifiant que, résolu contre une origine factice, l'hôte ne
  // change pas.
  try {
    const u = new URL(next, "https://openranking.invalid");
    if (u.origin !== "https://openranking.invalid") return "/";
    // WHATWG résout les segments « .. » avant de renvoyer pathname : une entrée
    // comme `/..//evil.com` commence pourtant bien par un seul `/` dans la
    // chaîne brute, puis devient `//evil.com`, interprété comme un hôte par le
    // navigateur lors de la redirection. Le contrôle doit donc porter sur le
    // chemin NORMALISÉ, pas seulement sur la saisie.
    if (u.pathname.startsWith("//")) return "/";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}

/**
 * Destination du lien de confirmation d'email (`emailRedirectTo` →
 * `/auth/callback?next=`). Pour une invitation `/i/…`, pose `?confirme=1`
 * afin que la landing sache afficher le message de bienvenue après
 * validation de l'adresse. Les autres destinations (accueil, etc.) sont
 * inchangées.
 */
export function cheminApresConfirmationEmail(next: string | null | undefined): string {
  const base = cheminInterneSur(next);
  if (!base.startsWith("/i/")) return base;
  try {
    const u = new URL(base, "https://openranking.invalid");
    u.searchParams.set("confirme", "1");
    return u.pathname + u.search + u.hash;
  } catch {
    return base;
  }
}
