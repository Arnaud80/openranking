/**
 * Résolution d'un lieu de jeu à partir d'un code postal. Source unique :
 * l'API Découpage administratif (geo.api.gouv.fr), qui renvoie le centroïde
 * de la commune. Aucun répertoire de clubs externe.
 *
 * Le navigateur n'envoie jamais de latitude. Cette fonction la recalcule.
 * Un club déjà présent dans le catalogue est relu par src/lib/clubs.ts, pas ici.
 */

import {
  codeCommuneValide,
  coordonneesEnFrance,
  normaliserCodePostal,
  normaliserNomClub,
  type AncreGeo,
} from "@/lib/geo";

const GEO_API = "https://geo.api.gouv.fr/communes";
const DELAI_MS = 4000;

export type CommuneTrouvee = {
  code: string;
  nom: string;
};

export type LieuResolu = {
  ancre: AncreGeo;
  club: string | null;
  codePostal: string;
  commune: string;
  codeCommune: string;
  latitude: number;
  longitude: number;
};

export type SaisieLieu =
  | { ancre: null }
  | { ancre: "club"; clubId: string }
  | { ancre: "club"; nom: string; codePostal: string; codeCommune?: string }
  | { ancre: "domicile"; codePostal: string; codeCommune?: string };

export type SaisieCodePostal =
  | { ancre: "club"; nom: string; codePostal: string; codeCommune?: string }
  | { ancre: "domicile"; codePostal: string; codeCommune?: string };

export type ResultatLieu =
  | { ok: true; lieu: LieuResolu }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

type Centre = { latitude: number; longitude: number };

type CommuneGeo = CommuneTrouvee & Centre;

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

export async function resoudreLieu(saisie: SaisieCodePostal): Promise<ResultatLieu> {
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
      codeCommune: choix.commune.code,
      latitude: choix.commune.latitude,
      longitude: choix.commune.longitude,
    },
  };
}
