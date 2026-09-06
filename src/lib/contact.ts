/**
 * Logique pure du formulaire de contact (/contact) : types, bornes, détection
 * du navigateur et validation. Aucun import — ce fichier est chargé côté
 * client (contact-form.tsx) comme côté serveur (l'action de page.tsx), il ne
 * doit donc jamais tirer email.ts (qui importe le client admin service-role) —
 * même séparation délibérée que format.ts vs federal-ranking.ts. La partie
 * serveur (construction de l'email, quota IP) vit dans contact-email.ts.
 */

export const CONTACT_DESTINATAIRE = "contact@openranking.fr";

export const TYPES_CONTACT = ["bug", "feedback", "partenariat", "autre"] as const;
export type TypeContact = (typeof TYPES_CONTACT)[number];

export const LIBELLES_TYPE_CONTACT: Record<TypeContact, string> = {
  bug: "Signaler un bug",
  feedback: "Feedback",
  partenariat: "Demande de partenariat",
  autre: "Autre",
};

/** Les types réservés aux joueurs connectés (l'expéditeur est alors identifié
 * côté serveur via sa session, jamais via un champ du formulaire). */
export const TYPES_CONTACT_CONNECTES: readonly TypeContact[] = ["bug", "feedback"];

export type ImageJointe = { nom: string; dataUrl: string };

export type DemandeContact = {
  type: TypeContact;
  /** Description du bug, retour ou message selon le type. */
  message: string;
  /** Types publics (partenariat/autre) uniquement. */
  prenom?: string;
  nom?: string;
  societe?: string;
  email?: string;
  /** Type bug uniquement — pré-remplis côté client, éditables. */
  os?: string;
  navigateur?: string;
  page?: string;
  images?: ImageJointe[];
  /** Honeypot anti-spam : champ invisible pour un humain, doit rester vide. */
  siteWeb: string;
  /** Timestamp (ms) du rendu de la page — piège temporel anti-spam. */
  t: number;
};

export const MAX_IMAGES = 3;
/** Longueur max d'un dataURL d'image (~1,5 Mo binaire une fois le base64 décodé). */
export const MAX_TAILLE_DATAURL = 2_000_000;
export const MIN_MESSAGE = 10;
export const MAX_MESSAGE = 5000;
/** Une soumission plus rapide que ça après le rendu de la page est un bot. */
export const DELAI_MIN_MS = 3000;
/** Au-delà, le timestamp est périmé (page restée ouverte 24 h ou valeur forgée). */
export const DELAI_MAX_MS = 24 * 60 * 60 * 1000;

const PREFIXE_DATAURL_IMAGE = /^data:image\/(jpeg|png|webp);base64,/;
const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Déduit OS et navigateur d'un user-agent — pré-remplissage best-effort du
 * formulaire de bug, toujours éditable par l'utilisateur. L'ordre des tests
 * compte : iOS avant macOS (les UA iPhone contiennent « like Mac OS X »),
 * Android avant Linux, Edge/Opera avant Chrome, Chrome avant Safari.
 */
export function analyserUserAgent(ua: string): { os: string; navigateur: string } {
  let os = "";
  if (ua.includes("Windows")) os = "Windows";
  else if (/iPhone|iPad|iPod/.test(ua)) os = "iOS";
  else if (ua.includes("Android")) os = "Android";
  else if (/Macintosh|Mac OS X/.test(ua)) os = "macOS";
  else if (ua.includes("Linux")) os = "Linux";

  let navigateur = "";
  if (/Edg\/|Edge\//.test(ua)) navigateur = "Edge";
  else if (/OPR\/|Opera/.test(ua)) navigateur = "Opera";
  else if (ua.includes("Firefox/")) navigateur = "Firefox";
  else if (ua.includes("Chrome/")) navigateur = "Chrome";
  else if (ua.includes("Safari/")) navigateur = "Safari";

  return { os, navigateur };
}

function emailInvalide(email: string): boolean {
  return email.length > 254 || /[\r\n]/.test(email) || !EMAIL_VALIDE.test(email);
}

/**
 * Valide une demande de contact. Appelée côté client avant l'envoi (feedback
 * immédiat) ET re-exécutée côté serveur dans l'action (défense en profondeur,
 * règle 1 de la checklist sécurité — ne jamais faire confiance au client).
 */
export function validerDemandeContact(d: DemandeContact, connecte: boolean): string[] {
  const erreurs: string[] = [];

  if (!TYPES_CONTACT.includes(d.type)) {
    return ["Type de demande invalide."];
  }
  if (TYPES_CONTACT_CONNECTES.includes(d.type) && !connecte) {
    return ["Connectez-vous pour envoyer ce type de demande."];
  }

  const message = d.message.trim();
  if (message.length < MIN_MESSAGE) {
    erreurs.push(`Le message est trop court (${MIN_MESSAGE} caractères minimum).`);
  } else if (message.length > MAX_MESSAGE) {
    erreurs.push(`Le message est trop long (${MAX_MESSAGE} caractères maximum).`);
  }

  if (d.type === "partenariat" || d.type === "autre") {
    if (!d.prenom?.trim()) erreurs.push("Le prénom est obligatoire.");
    if (!d.nom?.trim()) erreurs.push("Le nom est obligatoire.");
    if (d.type === "partenariat" && !d.societe?.trim()) {
      erreurs.push("La société est obligatoire.");
    }
    if (!d.email?.trim()) {
      erreurs.push("L'adresse email est obligatoire.");
    } else if (emailInvalide(d.email.trim())) {
      erreurs.push("L'adresse email est invalide.");
    }
    for (const [champ, valeur] of [
      ["prénom", d.prenom],
      ["nom", d.nom],
      ["société", d.societe],
    ] as const) {
      if ((valeur ?? "").length > 100) erreurs.push(`Le champ ${champ} est trop long.`);
    }
  }

  if (d.type === "bug") {
    for (const [champ, valeur] of [
      ["système d'exploitation", d.os],
      ["navigateur", d.navigateur],
      ["page", d.page],
    ] as const) {
      if ((valeur ?? "").length > 200) erreurs.push(`Le champ ${champ} est trop long.`);
    }
  }

  const images = d.images ?? [];
  if (images.length > 0) {
    if (d.type !== "bug") {
      erreurs.push("Les captures d'écran ne sont possibles que pour un signalement de bug.");
    } else if (images.length > MAX_IMAGES) {
      erreurs.push(`${MAX_IMAGES} captures d'écran maximum.`);
    } else {
      for (const image of images) {
        if (image.nom.length > 100 || !PREFIXE_DATAURL_IMAGE.test(image.dataUrl)) {
          erreurs.push("Une des captures d'écran n'est pas une image valide.");
          break;
        }
        if (image.dataUrl.length > MAX_TAILLE_DATAURL) {
          erreurs.push("Une des captures d'écran est trop volumineuse.");
          break;
        }
      }
    }
  }

  return erreurs;
}

/** Honeypot rempli = bot. Le serveur répond alors par un FAUX succès (rien
 * n'est envoyé) pour ne pas renseigner le bot sur la détection. */
export function estSpamHoneypot(d: Pick<DemandeContact, "siteWeb">): boolean {
  return d.siteWeb.trim() !== "";
}

/** Piège temporel : soumission trop rapide après le rendu (bot), timestamp
 * futur (forgé) ou périmé. Renvoie `null` si l'envoi est légitime, sinon le
 * motif — les deux cas méritent un message différent, une page laissée
 * ouverte une nuit n'a pas à s'entendre dire « patientez quelques secondes ».
 * `maintenant` injectable pour les tests. */
export function motifRefusTemporel(
  d: Pick<DemandeContact, "t">,
  maintenant: number
): "trop_rapide" | "perime" | null {
  const ecoule = maintenant - d.t;
  if (ecoule < DELAI_MIN_MS) return "trop_rapide";
  if (ecoule > DELAI_MAX_MS) return "perime";
  return null;
}

export const MESSAGES_REFUS_TEMPOREL: Record<"trop_rapide" | "perime", string> = {
  trop_rapide: "Veuillez patienter quelques secondes puis réessayer.",
  perime: "Cette page est restée ouverte trop longtemps. Rechargez-la puis renvoyez votre message.",
};
