/**
 * Résolution d'un lieu de jeu. Deux sources, sans clé et sans identité du
 * joueur : Data ES (installations sportives, ministère des Sports) pour
 * suggérer un club, et l'API Découpage administratif (geo.api.gouv.fr) pour
 * le centroïde d'une commune à partir d'un code postal.
 *
 * Le navigateur n'envoie jamais de latitude. Cette fonction la recalcule.
 */

import {
  codeCommuneValide,
  coordonneesEnFrance,
  installationIdValide,
  normaliserCodePostal,
  normaliserNomClub,
  normaliserRechercheClub,
  type AncreGeo,
} from "@/lib/geo";

const DATA_ES =
  "https://equipements.sports.gouv.fr/api/explore/v2.1/catalog/datasets/data-es-installation/records";
const GEO_API = "https://geo.api.gouv.fr/communes";
const DELAI_MS = 4000;

export type ClubTrouve = {
  installationId: string;
  nom: string;
  commune: string;
  codePostal: string;
};

export type CommuneTrouvee = {
  code: string;
  nom: string;
};

export type LieuResolu = {
  ancre: AncreGeo;
  club: string | null;
  codePostal: string;
  commune: string;
  latitude: number;
  longitude: number;
  geoSource: "data_es" | "code_postal";
  installationId: string | null;
};

export type SaisieLieu =
  | { ancre: null }
  | { ancre: "club"; installationId: string }
  | { ancre: "club"; nom: string; codePostal: string; codeCommune?: string }
  | { ancre: "domicile"; codePostal: string; codeCommune?: string };

export type ResultatLieu =
  | { ok: true; lieu: LieuResolu }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

type Centre = { latitude: number; longitude: number };

type CommuneGeo = CommuneTrouvee & Centre;

export function lireInstallationsDataEs(json: unknown): ClubTrouve[] {
  if (!json || typeof json !== "object" || !("results" in json) || !Array.isArray(json.results)) return [];
  const clubs: ClubTrouve[] = [];
  for (const row of json.results) {
    if (!row || typeof row !== "object") continue;
    const brut = row as Record<string, unknown>;
    const installationId = typeof brut.numero === "string" ? brut.numero : "";
    const nom = typeof brut.nom === "string" ? normaliserNomClub(brut.nom) : null;
    const commune = typeof brut.commune === "string" ? brut.commune.trim() : "";
    const codePostal = typeof brut.cp === "string" ? normaliserCodePostal(brut.cp) : null;
    if (!installationIdValide(installationId) || !nom || !commune || !codePostal) continue;
    clubs.push({ installationId, nom, commune, codePostal });
  }
  return clubs;
}

export function lireCentreInstallation(json: unknown): (ClubTrouve & Centre) | null {
  if (!json || typeof json !== "object" || !("results" in json) || !Array.isArray(json.results) || json.results.length !== 1) {
    return null;
  }
  const clubs = lireInstallationsDataEs(json);
  if (clubs.length !== 1) return null;
  const row = json.results[0] as Record<string, unknown>;
  const coords = row?.coordonnees;
  if (!coords || typeof coords !== "object") return null;
  const lat = (coords as { lat?: unknown }).lat;
  const lon = (coords as { lon?: unknown }).lon;
  if (typeof lat !== "number" || typeof lon !== "number" || !coordonneesEnFrance(lat, lon)) return null;
  return { ...clubs[0], latitude: lat, longitude: lon };
}

export function lireCommunesGeo(json: unknown): CommuneGeo[] {
  if (!Array.isArray(json)) return [];
  const communes: CommuneGeo[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object") continue;
    const brut = row as Record<string, unknown>;
    const code = typeof brut.code === "string" ? brut.code : "";
    const nom = typeof brut.nom === "string" ? brut.nom.trim() : "";
    const centre = brut.centre;
    const coordinates =
      centre && typeof centre === "object" && "coordinates" in centre
        ? (centre as { coordinates?: unknown }).coordinates
        : null;
    if (!codeCommuneValide(code) || !nom || !Array.isArray(coordinates) || coordinates.length < 2) continue;
    const longitude = coordinates[0];
    const latitude = coordinates[1];
    if (typeof latitude !== "number" || typeof longitude !== "number" || !coordonneesEnFrance(latitude, longitude)) {
      continue;
    }
    communes.push({ code, nom, latitude, longitude });
  }
  return communes;
}

async function lireJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DELAI_MS) });
  if (!response.ok) throw new Error(`géocodage ${response.status}`);
  return response.json();
}

export async function rechercherClubs(texte: string, codePostal?: string): Promise<
  { ok: true; clubs: ClubTrouve[] } | { ok: false; erreur: string }
> {
  const q = normaliserRechercheClub(texte);
  if (!q) return { ok: false, erreur: "Indiquez au moins deux lettres du nom du club." };
  const cp = codePostal ? normaliserCodePostal(codePostal) : null;
  if (codePostal && codePostal.trim() && !cp) {
    return { ok: false, erreur: "Le code postal doit comporter 5 chiffres." };
  }
  const where = cp ? `search(nom, "${q}") and cp="${cp}"` : `search(nom, "${q}")`;
  const url = `${DATA_ES}?where=${encodeURIComponent(where)}&select=numero,nom,commune,cp&limit=8`;
  try {
    const json = await lireJson(url);
    return { ok: true, clubs: lireInstallationsDataEs(json) };
  } catch {
    return {
      ok: false,
      erreur: "Le répertoire des clubs ne répond pas. Saisissez le nom et le code postal.",
    };
  }
}

async function communesDuCodePostal(codePostal: string): Promise<CommuneGeo[] | null> {
  const url = `${GEO_API}?codePostal=${codePostal}&fields=nom,code,centre,codesPostaux`;
  try {
    return lireCommunesGeo(await lireJson(url));
  } catch {
    return null;
  }
}

function choisirCommune(
  communes: CommuneGeo[],
  codeCommune: string | undefined
): { ok: true; commune: CommuneGeo } | { ok: false; erreur: string; communes: CommuneTrouvee[] } {
  if (communes.length === 0) {
    return { ok: false, erreur: "Aucune commune ne correspond à ce code postal.", communes: [] };
  }
  if (codeCommune) {
    if (!codeCommuneValide(codeCommune)) {
      return { ok: false, erreur: "Commune inconnue pour ce code postal.", communes: communes.map(({ code, nom }) => ({ code, nom })) };
    }
    const trouvee = communes.find((c) => c.code.toLowerCase() === codeCommune.toLowerCase());
    if (!trouvee) {
      return {
        ok: false,
        erreur: "Cette commune ne correspond pas au code postal.",
        communes: communes.map(({ code, nom }) => ({ code, nom })),
      };
    }
    return { ok: true, commune: trouvee };
  }
  if (communes.length === 1) return { ok: true, commune: communes[0] };
  return {
    ok: false,
    erreur: "Ce code postal couvre plusieurs communes. Choisissez la vôtre.",
    communes: communes.map(({ code, nom }) => ({ code, nom })),
  };
}

export async function resoudreLieu(saisie: SaisieLieu): Promise<ResultatLieu> {
  if (saisie.ancre === null) {
    return { ok: false, erreur: "Aucun lieu à enregistrer." };
  }

  if (saisie.ancre === "club" && "installationId" in saisie) {
    if (!installationIdValide(saisie.installationId)) {
      return { ok: false, erreur: "Ce club est introuvable." };
    }
    const where = `numero="${saisie.installationId}"`;
    const url = `${DATA_ES}?where=${encodeURIComponent(where)}&select=numero,nom,commune,cp,coordonnees&limit=1`;
    let installation: ReturnType<typeof lireCentreInstallation>;
    try {
      installation = lireCentreInstallation(await lireJson(url));
    } catch {
      return { ok: false, erreur: "Le répertoire des clubs ne répond pas. Saisissez le nom et le code postal." };
    }
    if (!installation) return { ok: false, erreur: "Ce club est introuvable dans le répertoire." };
    return {
      ok: true,
      lieu: {
        ancre: "club",
        club: installation.nom,
        codePostal: installation.codePostal,
        commune: installation.commune,
        latitude: installation.latitude,
        longitude: installation.longitude,
        geoSource: "data_es",
        installationId: installation.installationId,
      },
    };
  }

  const codePostal = normaliserCodePostal(saisie.codePostal);
  if (!codePostal) return { ok: false, erreur: "Le code postal doit comporter 5 chiffres." };

  let club: string | null = null;
  if (saisie.ancre === "club") {
    club = normaliserNomClub(saisie.nom);
    if (!club) return { ok: false, erreur: "Indiquez le nom du club (80 caractères maximum)." };
  }

  const communes = await communesDuCodePostal(codePostal);
  if (communes === null) {
    return { ok: false, erreur: "Le service de géocodage ne répond pas. Réessayez dans un instant." };
  }
  const choix = choisirCommune(communes, saisie.codeCommune);
  if (!choix.ok) return choix;

  return {
    ok: true,
    lieu: {
      ancre: saisie.ancre,
      club,
      codePostal,
      commune: choix.commune.nom,
      latitude: choix.commune.latitude,
      longitude: choix.commune.longitude,
      geoSource: "code_postal",
      installationId: null,
    },
  };
}
