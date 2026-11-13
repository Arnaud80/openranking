/**
 * Lecture du référentiel local des communes. Réservé au serveur : ce module
 * tire le client service-role. Un composant client ne doit pas l'importer.
 * Tant que l'import n'est pas marqué prêt, la saisie retombe sur geo.api.gouv.fr.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { codeCommuneValide, coordonneesEnFrance } from "@/lib/geo";

export type CommuneLocale = {
  code: string;
  nom: string;
  latitude: number;
  longitude: number;
};

export type LectureLocale = { prete: false } | { prete: true; communes: CommuneLocale[] };

type LigneCommune = {
  code: string;
  nom: string;
  latitude: number;
  longitude: number;
};

function communeLocale(row: LigneCommune): CommuneLocale | null {
  const nom = row.nom?.trim() ?? "";
  if (!codeCommuneValide(row.code) || !nom) return null;
  if (typeof row.latitude !== "number" || typeof row.longitude !== "number") return null;
  if (!coordonneesEnFrance(row.latitude, row.longitude)) return null;
  return { code: row.code, nom, latitude: row.latitude, longitude: row.longitude };
}

export async function lireCommunesLocales(codePostal: string): Promise<LectureLocale> {
  const admin = createAdminClient();
  const { data: etat, error: etatError } = await admin
    .from("communes_geo_etat")
    .select("prete")
    .eq("id", 1)
    .maybeSingle();
  if (etatError) throw etatError;
  if (!etat?.prete) return { prete: false };

  const { data, error } = await admin
    .from("communes_geo")
    .select("code, nom, latitude, longitude")
    .contains("codes_postaux", [codePostal])
    .order("nom");
  if (error) throw error;

  const communes: CommuneLocale[] = [];
  for (const row of data ?? []) {
    const commune = communeLocale(row as LigneCommune);
    if (commune) communes.push(commune);
  }
  return { prete: true, communes };
}
