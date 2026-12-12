/**
 * Catalogue interne des clubs. Rempli quand un joueur enregistre le sien.
 * Lecture et écriture réservées au service-role : la table n'est pas exposée
 * aux rôles anon ni authenticated. Le composant client ne doit pas importer
 * ce module (il tire le client admin).
 */

import { createAdminClient } from "@/lib/supabase/admin";
import {
  cleNomClub,
  coordonneesEnFrance,
  normaliserRechercheClub,
  normaliserCodePostal,
  normaliserNomClub,
  type ClubConnu,
} from "@/lib/geo";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ClubFiche = ClubConnu & {
  latitude: number;
  longitude: number;
};

type LigneClub = {
  id: string;
  nom: string;
  code_postal: string | null;
  code_commune?: string | null;
  commune: string;
  latitude: number;
  longitude: number;
};

function fiche(row: LigneClub): ClubFiche | null {
  if (!coordonneesEnFrance(row.latitude, row.longitude)) return null;
  const nom = normaliserNomClub(row.nom);
  const codePostal = normaliserCodePostal(row.code_postal);
  const commune = row.commune?.trim();
  if (!nom || (row.code_postal !== null && !codePostal) || !commune) return null;
  return { id: row.id, nom, commune, codePostal, codeCommune: row.code_commune, latitude: row.latitude, longitude: row.longitude };
}

export type ResultatRechercheClubs = { ok: true; clubs: ClubConnu[]; plus?: boolean } | { ok: false; erreur: string };

export async function rechercherClubs(texte: string): Promise<ResultatRechercheClubs> {
  const q = typeof texte === "string" ? normaliserRechercheClub(texte) : null;
  if (!q) return { ok: false, erreur: "Indiquez au moins deux lettres du nom du club ou de la ville." };
  const { data, error } = await createAdminClient().rpc("rechercher_clubs_lieu", { p_texte: q });
  if (error) return { ok: false, erreur: "La recherche de clubs a échoué. Réessayez." };
  const clubs: ClubConnu[] = [];
  for (const row of data ?? []) {
    const nom = normaliserNomClub(row.nom);
    const code = normaliserCodePostal(row.code_postal);
    const commune = typeof row.commune === "string" ? row.commune.trim() : "";
    if (!nom || (row.code_postal !== null && !code) || !commune) continue;
    clubs.push({ id: row.id, nom, commune, codePostal: code, codeCommune: row.code_commune, rue: row.rue });
  }
  return { ok: true, clubs: clubs.slice(0, 5), plus: clubs.length > 5 };
}

/** Relit la fiche. Les coordonnées ne viennent jamais du navigateur. */
export async function chargerClub(clubId: string): Promise<ClubFiche | null> {
  if (!UUID.test(clubId)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("clubs")
    .select("id, nom, code_postal, commune, code_commune, latitude, longitude")
    .eq("id", clubId)
    .eq("archived", false)
    .maybeSingle();
  if (error || !data) return null;
  return fiche(data);
}

/**
 * Insère le club, ou retrouve la fiche déjà créée pour le même nom
 * normalisé et la même commune, quel que soit le code postal connu. La graphie et le
 * point déjà stockés restent ceux du premier enregistrement.
 */
export async function assurerClub(userId: string, saisie: {
  nom: string;
  codePostal: string | null;
  commune: string;
  codeCommune: string;
  latitude: number;
  longitude: number;
}): Promise<{ ok: true; club: ClubFiche } | { ok: false; erreur: string }> {
  const nom = normaliserNomClub(saisie.nom);
  const codePostal = normaliserCodePostal(saisie.codePostal);
  const commune = saisie.commune.trim();
  if (!nom || (saisie.codePostal !== null && !codePostal) || !commune) {
    return { ok: false, erreur: "Ce club ne peut pas être enregistré." };
  }
  if (!coordonneesEnFrance(saisie.latitude, saisie.longitude)) {
    return { ok: false, erreur: "Ce club ne peut pas être enregistré." };
  }
  const nomNormalise = cleNomClub(nom);
  const admin = createAdminClient();
  const { data: clubId, error: insertError } = await admin.rpc("assurer_club_joueur", {p_auteur:userId,p_fiche:{
    nom, nom_normalise:nomNormalise, code_postal:codePostal, commune, code_commune:saisie.codeCommune,
    latitude:saisie.latitude,longitude:saisie.longitude,
  }});
  if (insertError) return { ok:false, erreur:insertError.code === "P0001" ? insertError.message : "Impossible d’enregistrer ce club." };

  const { data, error } = await admin
    .from("clubs")
    .select("id, nom, code_postal, commune, code_commune, latitude, longitude")
    .eq("archived", false)
    .eq("id", clubId)
    .maybeSingle();
  if (error || !data) return { ok: false, erreur: "Impossible d'enregistrer ce club." };
  const club = fiche(data);
  if (!club) return { ok: false, erreur: "Impossible d'enregistrer ce club." };
  return { ok: true, club };
}
