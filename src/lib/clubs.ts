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
  motifRechercheClub,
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
  code_postal: string;
  commune: string;
  latitude: number;
  longitude: number;
};

function fiche(row: LigneClub): ClubFiche | null {
  if (!coordonneesEnFrance(row.latitude, row.longitude)) return null;
  const nom = normaliserNomClub(row.nom);
  const codePostal = normaliserCodePostal(row.code_postal);
  const commune = row.commune?.trim();
  if (!nom || !codePostal || !commune) return null;
  return { id: row.id, nom, commune, codePostal, latitude: row.latitude, longitude: row.longitude };
}

export async function rechercherClubs(
  texte: string,
  codePostal?: string
): Promise<{ ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string }> {
  const motif = motifRechercheClub(texte);
  if (!motif) return { ok: false, erreur: "Indiquez au moins deux lettres du nom du club." };
  const cp = codePostal?.trim() ? normaliserCodePostal(codePostal) : null;
  if (codePostal?.trim() && !cp) {
    return { ok: false, erreur: "Le code postal doit comporter 5 chiffres." };
  }

  const admin = createAdminClient();
  let query = admin
    .from("clubs")
    .select("id, nom, code_postal, commune")
    .ilike("nom_normalise", motif)
    .order("nom")
    .limit(8);
  if (cp) query = query.eq("code_postal", cp);
  const { data, error } = await query;
  if (error) return { ok: false, erreur: "La recherche de clubs a échoué. Réessayez." };

  const clubs: ClubConnu[] = [];
  for (const row of data ?? []) {
    const nom = normaliserNomClub(row.nom);
    const code = normaliserCodePostal(row.code_postal);
    const commune = typeof row.commune === "string" ? row.commune.trim() : "";
    if (!nom || !code || !commune) continue;
    clubs.push({ id: row.id, nom, commune, codePostal: code });
  }
  return { ok: true, clubs };
}

/** Relit la fiche. Les coordonnées ne viennent jamais du navigateur. */
export async function chargerClub(clubId: string): Promise<ClubFiche | null> {
  if (!UUID.test(clubId)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("clubs")
    .select("id, nom, code_postal, commune, latitude, longitude")
    .eq("id", clubId)
    .maybeSingle();
  if (error || !data) return null;
  return fiche(data);
}

/**
 * Insère le club, ou retrouve la fiche déjà créée pour le même nom
 * normalisé, le même code postal et la même commune. La graphie et le
 * point déjà stockés restent ceux du premier enregistrement.
 */
export async function assurerClub(saisie: {
  nom: string;
  codePostal: string;
  commune: string;
  codeCommune: string;
  latitude: number;
  longitude: number;
}): Promise<{ ok: true; club: ClubFiche } | { ok: false; erreur: string }> {
  const nom = normaliserNomClub(saisie.nom);
  const codePostal = normaliserCodePostal(saisie.codePostal);
  const commune = saisie.commune.trim();
  if (!nom || !codePostal || !commune) {
    return { ok: false, erreur: "Ce club ne peut pas être enregistré." };
  }
  if (!coordonneesEnFrance(saisie.latitude, saisie.longitude)) {
    return { ok: false, erreur: "Ce club ne peut pas être enregistré." };
  }
  const nomNormalise = cleNomClub(nom);
  const admin = createAdminClient();
  const { error: insertError } = await admin.from("clubs").upsert(
    {
      nom,
      nom_normalise: nomNormalise,
      code_postal: codePostal,
      commune,
      code_commune: saisie.codeCommune,
      latitude: saisie.latitude,
      longitude: saisie.longitude,
    },
    { onConflict: "nom_normalise,code_postal,commune", ignoreDuplicates: true }
  );
  if (insertError) return { ok: false, erreur: "Impossible d'enregistrer ce club." };

  const { data, error } = await admin
    .from("clubs")
    .select("id, nom, code_postal, commune, latitude, longitude")
    .eq("nom_normalise", nomNormalise)
    .eq("code_postal", codePostal)
    .eq("commune", commune)
    .maybeSingle();
  if (error || !data) return { ok: false, erreur: "Impossible d'enregistrer ce club." };
  const club = fiche(data);
  if (!club) return { ok: false, erreur: "Impossible d'enregistrer ce club." };
  return { ok: true, club };
}
