/**
 * Lieu de rattachement d'un tournoi : club du catalogue, ou ville.
 * Fonctions pures. La résolution (géocodage, catalogue) vit dans
 * lieu-tournoi-resolution.ts, que le client ne doit pas importer.
 */

import { normaliserCodePostal, normaliserNomClub } from "@/lib/geo";

export const PHRASE_LIEU_MATCHS_TOURNOI =
  "Les matchs se décident entre les joueurs. Ils n'ont pas à se jouer dans le club ou la ville de rattachement du tournoi.";

export type SaisieLieuTournoi =
  | { ancre: "club"; clubId: string }
  | { ancre: "club"; nom: string; codePostal: string; codeCommune?: string }
  | { ancre: "commune"; codePostal: string; codeCommune?: string };

/** Lieu déjà confirmé dans l'assistant, sans coordonnées. */
export type LieuTournoiChoisi =
  | { ancre: "club"; clubId: string; nom: string; commune: string; codePostal: string | null }
  | { ancre: "club"; nom: string; codePostal: string; codeCommune: string; commune: string }
  | { ancre: "commune"; codePostal: string; codeCommune: string; commune: string };

export function titreLieuTournoi(ancre: string | null | undefined): string | null {
  if (ancre === "club") return "Club de rattachement";
  if (ancre === "commune") return "Ville de rattachement";
  return null;
}

/** Ligne publique. Le code postal s'ajoute à l'affichage, il n'est pas dans ce libellé. */
export function libelleLieuTournoi(lieu: {
  ancre: string | null | undefined;
  club: string | null | undefined;
  commune: string | null | undefined;
} | null): string | null {
  if (!lieu) return null;
  const commune = lieu.commune?.trim() ?? "";
  if (lieu.ancre === "club") {
    const club = lieu.club?.trim() ?? "";
    if (!club) return null;
    return commune ? `${club} · ${commune}` : club;
  }
  if (lieu.ancre === "commune") return commune || null;
  return null;
}

export function clubIdDuLieu(lieu: LieuTournoiChoisi | null): string {
  return lieu?.ancre === "club" && "clubId" in lieu ? lieu.clubId : "";
}

export function codeCommuneDuLieu(lieu: LieuTournoiChoisi | null): string {
  return lieu && "codeCommune" in lieu ? lieu.codeCommune : "";
}

export function nomClubDuLieu(lieu: LieuTournoiChoisi | null): string {
  return lieu?.ancre === "club" ? lieu.nom : "";
}

/** Relit les champs cachés du formulaire de création. Ne fait pas confiance au libellé affiché. */
export function lireSaisieLieuTournoi(champs: {
  ancre: string;
  clubId: string;
  nom: string;
  codePostal: string;
  codeCommune: string;
}): { ok: true; saisie: SaisieLieuTournoi } | { ok: false; erreur: string } {
  const ancre = champs.ancre.trim();
  const codeCommune = champs.codeCommune.trim() || undefined;
  if (ancre === "club" && champs.clubId.trim()) {
    return { ok: true, saisie: { ancre: "club", clubId: champs.clubId.trim() } };
  }
  if (ancre === "club") {
    const nom = normaliserNomClub(champs.nom);
    const codePostal = normaliserCodePostal(champs.codePostal);
    if (!nom) return { ok: false, erreur: "Indiquez le club de rattachement du tournoi." };
    if (!codePostal) return { ok: false, erreur: "Le code postal du club doit comporter 5 chiffres." };
    return { ok: true, saisie: { ancre: "club", nom, codePostal, codeCommune } };
  }
  if (ancre === "commune") {
    const codePostal = normaliserCodePostal(champs.codePostal);
    if (!codePostal) return { ok: false, erreur: "Le code postal de la ville doit comporter 5 chiffres." };
    return { ok: true, saisie: { ancre: "commune", codePostal, codeCommune } };
  }
  return { ok: false, erreur: "Indiquez le club ou la ville de rattachement du tournoi." };
}
