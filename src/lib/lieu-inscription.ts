/**
 * Le formulaire d'inscription par email n'a pas encore de session : le lieu
 * voyage dans les métadonnées Auth (chaînes plates) et n'est géocodé qu'au
 * callback, une fois le compte créé. Aucun import serveur ici — le formulaire
 * client en a besoin.
 */

import type { SaisieLieu } from "@/lib/geocodage";

export type MetadonneesLieu = {
  lieu_ancre: string;
  lieu_club_id: string;
  lieu_nom: string;
  lieu_code_postal: string;
  lieu_code_commune: string;
};

function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur.trim() : "";
}

export function metadonneesLieu(saisie: Exclude<SaisieLieu, { ancre: null }>): MetadonneesLieu {
  if (saisie.ancre === "club" && "clubId" in saisie) {
    return {
      lieu_ancre: "club",
      lieu_club_id: saisie.clubId,
      lieu_nom: "",
      lieu_code_postal: "",
      lieu_code_commune: "",
    };
  }
  if (saisie.ancre === "club") {
    return {
      lieu_ancre: "club",
      lieu_club_id: "",
      lieu_nom: saisie.nom,
      lieu_code_postal: saisie.codePostal,
      lieu_code_commune: saisie.codeCommune ?? "",
    };
  }
  return {
    lieu_ancre: "domicile",
    lieu_club_id: "",
    lieu_nom: "",
    lieu_code_postal: saisie.codePostal,
    lieu_code_commune: saisie.codeCommune ?? "",
  };
}

export function lieuDepuisMetadonnees(meta: object | null | undefined): Exclude<SaisieLieu, { ancre: null }> | null {
  if (!meta) return null;
  const brut = meta as Record<string, unknown>;
  const ancre = texte(brut.lieu_ancre);
  if (ancre === "club") {
    const clubId = texte(brut.lieu_club_id);
    if (clubId) return { ancre: "club", clubId };
    const nom = texte(brut.lieu_nom);
    const codePostal = texte(brut.lieu_code_postal);
    const codeCommune = texte(brut.lieu_code_commune);
    if (!nom || (!codePostal && !codeCommune)) return null;
    return { ancre: "club", nom, codePostal, ...(codeCommune ? { codeCommune } : {}) };
  }
  if (ancre === "domicile") {
    const codePostal = texte(brut.lieu_code_postal);
    if (!codePostal) return null;
    const codeCommune = texte(brut.lieu_code_commune);
    return { ancre: "domicile", codePostal, ...(codeCommune ? { codeCommune } : {}) };
  }
  return null;
}
