/**
 * Résolution d'un lieu de jeu à partir d'un code postal. La copie locale
 * (`communes_geo`) répond quand l'import est prêt. Sinon, et seulement alors,
 * l'API Découpage administratif (geo.api.gouv.fr) renvoie le centroïde.
 * Aucun répertoire de clubs externe.
 *
 * Le navigateur n'envoie jamais de latitude. Cette fonction la recalcule.
 * Un club déjà présent dans le catalogue est relu par src/lib/clubs.ts, pas ici.
 */

import { lireCommunesLocales, lireCommuneParCode, type LectureLocale } from "@/lib/communes-geo";
import {
  codeCommuneValide,
  coordonneesEnFrance,
  normaliserCodePostal,
  normaliserNomClub,
  type AncreGeo,
} from "@/lib/geo";

const GEO_API = "https://geo.api.gouv.fr/communes";
export const DELAI_GEOCODAGE_MS = 15_000;
export const ESSAIS_GEOCODAGE = 2;

export type CommuneTrouvee = {
  code: string;
  nom: string;
};

export type LieuResolu = {
  ancre: AncreGeo;
  club: string | null;
  codePostal: string | null;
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

export function messageEchecGeocodage(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") return "délai dépassé";
    return err.message;
  }
  return String(err);
}

/** Réponse locale si l'import est prêt, même vide. L'API ne sert que tant que la copie n'est pas prête. */
export function suiteApresReferentiel(
  lecture: LectureLocale
): { api: true } | { api: false; communes: CommuneGeo[] } {
  if (!lecture.prete) return { api: true };
  return { api: false, communes: lecture.communes };
}

export async function lireJsonGeo(
  url: string,
  fetchImpl: typeof fetch = fetch,
  delaiMs = DELAI_GEOCODAGE_MS,
  essais = ESSAIS_GEOCODAGE
): Promise<unknown> {
  let dernier: unknown;
  for (let essai = 0; essai < essais; essai++) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(delaiMs) });
      if (!response.ok) throw new Error(`géocodage ${response.status}`);
      return response.json();
    } catch (err) {
      dernier = err;
      console.error("[géocodage]", messageEchecGeocodage(err));
    }
  }
  throw dernier instanceof Error ? dernier : new Error("géocodage");
}

async function communesDuCodePostal(codePostal: string): Promise<CommuneGeo[] | null> {
  let lecture: LectureLocale;
  try {
    lecture = await lireCommunesLocales(codePostal);
  } catch (err) {
    console.error("[géocodage] référentiel", messageEchecGeocodage(err));
    lecture = { prete: false };
  }
  const suite = suiteApresReferentiel(lecture);
  if (!suite.api) return suite.communes;

  const url = `${GEO_API}?codePostal=${encodeURIComponent(codePostal)}&fields=nom,code,centre,codesPostaux`;
  try {
    return lireCommunesGeo(await lireJsonGeo(url));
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
  if (!saisie || typeof saisie !== "object" || !["club", "domicile"].includes(saisie.ancre)
    || typeof saisie.codePostal !== "string"
    || (saisie.codeCommune !== undefined && typeof saisie.codeCommune !== "string")
    || (saisie.ancre === "club" && typeof saisie.nom !== "string")) {
    return { ok: false, erreur: "Sélectionnez un lieu de jeu valide." };
  }
  // Nouveau parcours : seule l'identité de la commune est fournie. Le serveur
  // relit son centre et ses codes postaux, jamais les coordonnées du client.
  if (saisie.ancre === "club" && !saisie.codePostal && saisie.codeCommune) {
    const nom = normaliserNomClub(saisie.nom);
    if (!nom) return { ok: false, erreur: "Indiquez le nom du club (80 caractères maximum)." };
    if (!codeCommuneValide(saisie.codeCommune)) return { ok: false, erreur: "Sélectionnez une ville proposée." };
    try {
      const commune = await lireCommuneParCode(saisie.codeCommune);
      if (!commune) return { ok: false, erreur: "Cette ville n’est plus disponible. Sélectionnez-la à nouveau." };
      return { ok: true, lieu: { ancre: "club", club: nom,
        codePostal: commune.codesPostaux.length === 1 ? commune.codesPostaux[0] : null,
        commune: commune.nom, codeCommune: commune.code,
        latitude: commune.latitude, longitude: commune.longitude } };
    } catch {
      return { ok: false, erreur: "Le service de villes est indisponible. Réessayez." };
    }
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
      codeCommune: choix.commune.code,
      latitude: choix.commune.latitude,
      longitude: choix.commune.longitude,
    },
  };
}
