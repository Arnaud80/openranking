/**
 * Ancre géographique d'un joueur : club de rattachement, ou code postal du
 * domicile s'il n'a pas de club. Fonctions pures — le géocodage réseau vit
 * dans geocodage.ts, le catalogue dans clubs.ts, la distance affichée est l'entier renvoyé par la RPC
 * `distance_km` (même formule, cf. migration 033).
 */

export const RAYONS_KM = [10, 25, 50, 100] as const;
export type RayonKm = (typeof RAYONS_KM)[number];
export const RAYON_KM_DEFAUT: RayonKm = 25;

export type AncreGeo = "club" | "domicile";

export const CLUB_NOM_MAX = 80;

/** Rectangle couvrant la métropole et l'outre-mer proche (la Guyane, les
 * Antilles, La Réunion, Mayotte). Ce rectangle contient aussi le point
 * (0, 0), qui n'est jamais un centroïde français : on le refuse à part. */
export function coordonneesEnFrance(latitude: number, longitude: number): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude === 0 && longitude === 0) return false;
  return latitude >= -25 && latitude <= 52 && longitude >= -65 && longitude <= 56;
}

export function normaliserCodePostal(valeur: string | null | undefined): string | null {
  const v = valeur?.trim() ?? "";
  return /^[0-9]{5}$/.test(v) ? v : null;
}

/** Chiffres saisis dans un champ code postal, plafonnés à 5. */
export function saisieCodePostal(valeur: string): string {
  return valeur.replace(/\D/g, "").slice(0, 5);
}

/**
 * Code postal à prendre en compte, ou null s'il est déjà celui du champ.
 * Chrome peut réécrire la même valeur sans que la saisie ait changé.
 */
export function codePostalNouveau(connu: string, brut: string): string | null {
  const suivant = saisieCodePostal(brut);
  if (suivant === saisieCodePostal(connu)) return null;
  return suivant;
}

export function normaliserNomClub(valeur: string): string | null {
  const v = valeur.trim().replace(/\s+/g, " ");
  if (!v || v.length > CLUB_NOM_MAX) return null;
  return v;
}

/** Texte d'une recherche dans le catalogue interne. Retire les jokers LIKE
 * et les séparateurs qui casseraient le filtre, sans jamais y mettre
 * l'identité du joueur. */
export function normaliserRechercheClub(valeur: string): string | null {
  const v = valeur
    .trim()
    .replace(/["'%_\\;,]/g, "")
    .replace(/\s+/g, " ");
  if (v.length < 2 || v.length > 60) return null;
  return v;
}

/** Clé de dédoublonnage : minuscules, sans accents. La première graphie
 * affichée (colonne nom) reste celle du premier joueur qui a créé le club. */
export function cleNomClub(nom: string): string {
  return nom.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Préfixe d'un filtre ville ou club : dès le premier caractère, sans joker LIKE. */
export function prefixeFiltre(valeur: string): string | null {
  const v = valeur
    .trim()
    .replace(/["'%_\\;,]/g, "")
    .replace(/\s+/g, " ");
  if (v.length < 1 || v.length > 60) return null;
  return v;
}

/** Motif ILIKE sur clubs.nom_normalise. */
export function motifRechercheClub(valeur: string): string | null {
  const q = normaliserRechercheClub(valeur);
  if (!q) return null;
  return `%${cleNomClub(q)}%`;
}

export type ClubConnu = {
  id: string;
  nom: string;
  commune: string;
  codePostal: string | null;
  codeCommune?: string | null;
  rue?: string | null;
};

/** Code INSEE commune, y compris la Corse (2A, 2B). */
export function codeCommuneValide(code: string): boolean {
  return /^[0-9][0-9ABab][0-9]{3}$/.test(code);
}

export function rayonKm(valeur: string | undefined | null): RayonKm | null {
  const n = Number(valeur);
  return (RAYONS_KM as readonly number[]).includes(n) ? (n as RayonKm) : null;
}

/**
 * Distance à vol d'oiseau, en kilomètres entiers. Même formule que
 * `public.distance_km` (rayon terrestre 6371 km, arrondi au plus proche).
 * 0 signifie « moins d'un kilomètre ».
 */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const terre = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return Math.round(terre * c);
}

export function libelleDistance(km: number | null | undefined): string | null {
  if (km == null || !Number.isFinite(km) || km < 0) return null;
  if (km < 1) return "à moins d'1 km";
  return `à ${km} km`;
}

/**
 * Ligne sous le nom. Le club prime. Sans club, la commune seule — jamais le
 * code postal du domicile. Un club hérité (texte sans ancre) reste affiché.
 */
export function libelleLieu(lieu: {
  ancre: AncreGeo | null;
  club: string | null;
  commune: string | null;
}): string | null {
  if (lieu.ancre === "domicile") {
    return lieu.commune ? `Sans club · ${lieu.commune}` : null;
  }
  if (lieu.club) return lieu.club;
  return null;
}
