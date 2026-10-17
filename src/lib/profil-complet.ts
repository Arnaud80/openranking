/**
 * Un joueur ne peut défier, déclarer un match ou s'inscrire à un tournoi
 * qu'avec un prénom, un nom, et une ancre (club ou ville). Les colonnes
 * restent nullables : le compte Google est créé avant le lieu, que seul
 * le serveur sait géocoder.
 */

export const MESSAGE_PROFIL_INCOMPLET =
  "Indiquez votre prénom, votre nom et votre club ou votre ville dans Mon profil.";

export const MESSAGE_PROFIL_INCOMPLET_TIERS =
  "Ce joueur n'a pas encore indiqué son prénom, son nom et son club ou sa ville.";

type ProfilIdentite = {
  prenom?: string | null;
  nom?: string | null;
  ancre_geo?: string | null;
} | null | undefined;

export function raisonProfilIncomplet(profil: ProfilIdentite): string | null {
  const prenom = profil?.prenom?.trim();
  const nom = profil?.nom?.trim();
  const ancre = profil?.ancre_geo;
  if (prenom && nom && (ancre === "club" || ancre === "domicile")) return null;
  return MESSAGE_PROFIL_INCOMPLET;
}
