/** Dernière méthode de connexion, mémorisée dans ce navigateur seulement.
 * Ce n'est pas une donnée de compte : un autre appareil ne la connaît pas. */

export const METHODES_AUTH = ["email", "google", "facebook", "x"] as const;
export type MethodeAuth = (typeof METHODES_AUTH)[number];

const CLE = "openranking.methode-auth";
const EVENEMENT = "openranking-methode-auth";

export type IdentiteAuth = {
  provider?: string | null;
  last_sign_in_at?: string | null;
  updated_at?: string | null;
};

/** `twitter` est l'ancien identifiant OAuth 1.0a ; le bouton actuel envoie `x`. */
export function normaliserMethodeAuth(valeur: string | null | undefined): MethodeAuth | null {
  if (valeur === "twitter") return "x";
  if (valeur === "email" || valeur === "google" || valeur === "facebook" || valeur === "x") {
    return valeur;
  }
  return null;
}

/** GoTrue fige `last_sign_in_at` au rattachement de l'identité et ne le réécrit
 * pas aux connexions suivantes. `updated_at` avance, lui, quand cette identité
 * sert vraiment à se connecter. On retient donc la plus tardive des deux. */
function instantIdentite(identite: IdentiteAuth): number {
  let meilleur = Number.NEGATIVE_INFINITY;
  for (const valeur of [identite.last_sign_in_at, identite.updated_at]) {
    const instant = valeur ? Date.parse(valeur) : Number.NaN;
    if (!Number.isNaN(instant) && instant > meilleur) meilleur = instant;
  }
  return meilleur;
}

/** Identité dont la dernière connexion est la plus récente. Sans date exploitable,
 * on retombe sur le fournisseur d'origine du compte. */
export function methodeDepuisIdentites(
  identites: IdentiteAuth[] | null | undefined,
  providerPrincipal?: string | null
): MethodeAuth | null {
  let retenue: { methode: MethodeAuth; instant: number } | null = null;
  for (const identite of identites ?? []) {
    const methode = normaliserMethodeAuth(identite.provider);
    if (!methode) continue;
    const instant = instantIdentite(identite);
    if (!retenue || instant > retenue.instant) {
      retenue = { methode, instant };
    }
  }
  return retenue?.methode ?? normaliserMethodeAuth(providerPrincipal);
}

export function lireDerniereMethode(): MethodeAuth | null {
  if (typeof window === "undefined") return null;
  try {
    return normaliserMethodeAuth(window.localStorage.getItem(CLE));
  } catch {
    return null;
  }
}

export function memoriserDerniereMethode(methode: MethodeAuth): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE, methode);
    window.dispatchEvent(new Event(EVENEMENT));
  } catch {
    // Navigation privée : l'indication est un confort, la connexion n'en dépend pas.
  }
}

export function abonnerMethodeAuth(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(EVENEMENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENEMENT, callback);
  };
}
