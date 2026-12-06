/**
 * Un joueur ne peut pas quitter l'inscription, défier, déclarer un match ou
 * s'inscrire à un tournoi sans prénom, nom, genre et ancre (club ou ville).
 * Les colonnes restent nullables : le compte Google est créé avant que le
 * joueur ait pu les saisir, et seul le serveur sait géocoder le lieu.
 */

export const MESSAGE_PROFIL_INCOMPLET =
  "Indiquez votre prénom, votre nom, votre genre et votre club ou votre ville.";

export const MESSAGE_PROFIL_INCOMPLET_TIERS =
  "Ce joueur n'a pas encore indiqué son prénom, son nom, son genre et son club ou sa ville.";

type ProfilIdentite = {
  prenom?: string | null;
  nom?: string | null;
  sexe?: string | null;
  ancre_geo?: string | null;
} | null | undefined;

export function raisonProfilIncomplet(profil: ProfilIdentite): string | null {
  const prenom = profil?.prenom?.trim();
  const nom = profil?.nom?.trim();
  const sexe = profil?.sexe;
  const ancre = profil?.ancre_geo;
  if (prenom && nom && (sexe === "F" || sexe === "M") && (ancre === "club" || ancre === "domicile")) {
    return null;
  }
  return MESSAGE_PROFIL_INCOMPLET;
}

/**
 * Tant que le profil est incomplet, le middleware renvoie vers /profile.
 * /profile lui-même, l'échange OAuth, les routes API et la page post-suppression
 * restent accessibles.
 */
export function doitForcerCompletionProfil(pathname: string): boolean {
  if (pathname === "/system-design") return false;
  if (pathname === "/clubs" || pathname.startsWith("/clubs/")) return false;
  if (pathname === "/mentions-legales" || pathname === "/contact") return false;
  if (pathname === "/profile" || pathname.startsWith("/profile/")) return false;
  if (pathname === "/auth" || pathname.startsWith("/auth/")) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  if (pathname === "/compte-supprime") return false;
  return true;
}
