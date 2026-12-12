/**
 * Lecture du référentiel local des communes. Réservé au serveur : ce module
 * tire le client service-role. Un composant client ne doit pas l'importer.
 * Tant que l'import n'est pas marqué prêt, la saisie retombe sur geo.api.gouv.fr.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { codeCommuneValide, coordonneesEnFrance } from "@/lib/geo";
import { chercherVillesClub, type VilleClub } from "@/lib/club-adresse";

export type CommuneLocale = {
  code: string;
  nom: string;
  latitude: number;
  longitude: number;
};

export type LectureLocale =
  | { prete: false }
  | { prete: true; communes: CommuneLocale[] };

type LigneCommune = {
  code: string;
  nom: string;
  latitude: number;
  longitude: number;
};

function communeLocale(row: LigneCommune): CommuneLocale | null {
  const nom = row.nom?.trim() ?? "";
  if (!codeCommuneValide(row.code) || !nom) return null;
  if (typeof row.latitude !== "number" || typeof row.longitude !== "number")
    return null;
  if (!coordonneesEnFrance(row.latitude, row.longitude)) return null;
  return {
    code: row.code,
    nom,
    latitude: row.latitude,
    longitude: row.longitude,
  };
}

export async function lireCommunesLocales(
  codePostal: string,
): Promise<LectureLocale> {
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

export type ResultatVilles =
  | { ok: true; villes: VilleClub[]; plus?: boolean }
  | { ok: false; erreur: string };

/** Recherche publique bornée ; aucune donnée de joueur n'est lue. */
export async function chercherVillesLieu(
  texte: string,
): Promise<ResultatVilles> {
  if (
    typeof texte !== "string" ||
    texte.trim().length < 2 ||
    texte.length > 100
  ) {
    return {
      ok: false,
      erreur: "Saisissez au moins deux lettres de la ville.",
    };
  }
  try {
    const { data, error } = await createAdminClient().rpc(
      "rechercher_communes_lieu",
      { p_texte: texte },
    );
    if (error) throw error;
    const villes: VilleClub[] = data?.prete
      ? data.villes
      : await chercherVillesClub(texte);
    return { ok: true, villes: villes.slice(0, 5), plus: villes.length > 5 };
  } catch {
    return {
      ok: false,
      erreur: "La recherche de villes est indisponible. Réessayez.",
    };
  }
}

type CommuneComplete = CommuneLocale & { codesPostaux: string[] };

export function lireCommuneComplete(row: unknown): CommuneComplete | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const centre = r.centre as { coordinates?: unknown[] } | undefined;
  const latitude = r.latitude ?? centre?.coordinates?.[1];
  const longitude = r.longitude ?? centre?.coordinates?.[0];
  if (
    typeof r.code !== "string" ||
    typeof r.nom !== "string" ||
    typeof latitude !== "number" ||
    typeof longitude !== "number"
  )
    return null;
  const commune = communeLocale({
    code: r.code,
    nom: r.nom,
    latitude,
    longitude,
  });
  const codes = r.codes_postaux ?? r.codesPostaux;
  if (
    !commune ||
    !Array.isArray(codes) ||
    !codes.length ||
    codes.some((c) => typeof c !== "string" || !/^\d{5}$/.test(c))
  )
    return null;
  return { ...commune, codesPostaux: [...new Set(codes)] };
}

export async function lireCommuneParCode(
  code: string,
): Promise<CommuneComplete | null> {
  if (!codeCommuneValide(code)) return null;
  code = code.toUpperCase();
  const admin = createAdminClient();
  const { data: etat, error: etatError } = await admin
    .from("communes_geo_etat")
    .select("prete")
    .eq("id", 1)
    .maybeSingle();
  if (etatError) throw etatError;
  if (etat?.prete) {
    const { data, error } = await admin
      .from("communes_geo")
      .select("code,nom,codes_postaux,latitude,longitude")
      .eq("code", code)
      .maybeSingle();
    if (error) throw error;
    return lireCommuneComplete(data);
  }
  const url = new URL(
    `https://geo.api.gouv.fr/communes/${encodeURIComponent(code)}`,
  );
  url.searchParams.set("fields", "nom,code,centre,codesPostaux");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 86400 },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Référentiel indisponible");
  const commune = lireCommuneComplete(await response.json());
  return commune?.code === code ? commune : null;
}
