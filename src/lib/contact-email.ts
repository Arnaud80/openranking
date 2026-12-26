import { isIP } from "node:net";
import { echapperHtml, emailTemplate } from "@/lib/email";
import type { DemandeContact, TypeContact } from "@/lib/contact";
import { LIBELLES_TYPE_CONTACT } from "@/lib/contact";

/**
 * Partie serveur du formulaire de contact : construction de l'email envoyé à
 * contact@openranking.fr et quota IP. Séparée de contact.ts (client-safe)
 * parce que email.ts importe le client admin service-role — cf. le commentaire
 * en tête de contact.ts. Les fonctions restent pures/injectables pour être
 * testées dans contact-email.test.ts.
 */

export const QUOTA_IP = 5;
export const FENETRE_QUOTA_MS = 60 * 60 * 1000;

export type ExpediteurContact = {
  /** Prénom et nom du joueur connecté (bug/feedback) — absent pour les types publics. */
  nom?: string;
  email: string;
  /** Id du joueur connecté, pour le lien vers son profil dans l'email. */
  userId?: string;
};

const TITRES: Record<TypeContact, string> = {
  bug: "Signalement de bug",
  feedback: "Feedback joueur",
  partenariat: "Demande de partenariat",
  autre: "Message de contact",
};

/** Un sujet d'email est du texte brut : jamais de saut de ligne, tronqué. */
function nettoyerSujet(valeur: string | null | undefined): string {
  return String(valeur ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 80);
}

function ligne(libelle: string, valeur: string | null | undefined): string {
  if (!valeur?.trim()) return "";
  return `<strong>${libelle} :</strong> ${echapperHtml(valeur.trim())}<br/>`;
}

/**
 * Construit sujet, corps HTML et pièces jointes de l'email de contact. Toute
 * valeur utilisateur passe par echapperHtml AVANT l'ajout du balisage voulu
 * (règle 5 de la checklist sécurité) ; les `\n` de la description deviennent
 * des `<br/>` APRÈS l'échappement. `origine` est passée en paramètre (plutôt
 * qu'importer siteOrigin(), qui lit headers()) pour rester pur et testable.
 */
export function construireEmailContact(
  d: DemandeContact,
  expediteur: ExpediteurContact,
  origine: string
): { sujet: string; html: string; attachments: { filename: string; content: string }[] } {
  const nomJoueur = nettoyerSujet(expediteur.nom) || nettoyerSujet(expediteur.email);
  let sujet: string;
  switch (d.type) {
    case "bug":
      sujet = `[Contact] Bug signalé par ${nomJoueur}`;
      break;
    case "feedback":
      sujet = `[Contact] Feedback de ${nomJoueur}`;
      break;
    case "partenariat":
      sujet = `[Contact] Demande de partenariat — ${nettoyerSujet(d.prenom)} ${nettoyerSujet(d.nom)} (${nettoyerSujet(d.societe)})`;
      break;
    default:
      sujet = `[Contact] Message de ${nettoyerSujet(d.prenom)} ${nettoyerSujet(d.nom)}`;
  }

  const lignes: string[] = [ligne("Type", LIBELLES_TYPE_CONTACT[d.type])];
  if (d.type === "bug" || d.type === "feedback") {
    lignes.push(ligne("Joueur", expediteur.nom ?? expediteur.email));
    lignes.push(ligne("Email", expediteur.email));
    if (expediteur.userId) {
      lignes.push(ligne("Profil", `${origine}/players/${expediteur.userId}`));
    }
  } else {
    lignes.push(ligne("Prénom", d.prenom));
    lignes.push(ligne("Nom", d.nom));
    lignes.push(ligne("Société", d.societe));
    lignes.push(ligne("Email", d.email));
  }
  if (d.type === "bug") {
    lignes.push(ligne("Système d'exploitation", d.os));
    lignes.push(ligne("Navigateur", d.navigateur));
    lignes.push(ligne("Page concernée", d.page));
  }

  const description = echapperHtml(d.message.trim()).replace(/\n/g, "<br/>");
  const messageHtml = `${lignes.join("")}<br/>${description}`;

  const attachments = (d.images ?? []).map((image, i) => {
    const extension = image.dataUrl.startsWith("data:image/png") ? "png" : image.dataUrl.startsWith("data:image/webp") ? "webp" : "jpg";
    return {
      filename: `capture-${i + 1}.${extension}`,
      content: image.dataUrl.replace(/^data:image\/[a-z]+;base64,/, ""),
    };
  });

  return {
    sujet,
    html: emailTemplate(TITRES[d.type], messageHtml, origine, "Ouvrir Openranking"),
    attachments,
  };
}

/** Horodatages des envois récents par IP. Écrêtage best-effort : chaque
 * instance serverless a sa propre Map, remise à zéro aux cold starts — voulu
 * comme une couche parmi d'autres (honeypot, piège temporel, validation), pas
 * comme une garantie. Pas de Redis/KV tant que le besoin réel ne le justifie
 * pas. */
const envoisParIp = new Map<string, number[]>();

function verifierQuotaCle(cle: string, maintenant: number): boolean {
  const recents = (envoisParIp.get(cle) ?? []).filter((t) => maintenant - t < FENETRE_QUOTA_MS);
  if (recents.length >= QUOTA_IP) {
    envoisParIp.set(cle, recents);
    return false;
  }
  recents.push(maintenant);
  envoisParIp.set(cle, recents);
  return true;
}

/** `true` si l'envoi est autorisé (et le comptabilise), `false` si le quota
 * horaire de l'IP est atteint. `maintenant` injectable pour les tests. */
export function verifierQuotaIp(ip: string, maintenant = Date.now()): boolean {
  return verifierQuotaCle(`ip:${ip}`, maintenant);
}

/** Quota distinct pour les signalements authentifiés : une personne ne peut
 * pas envoyer un flux illimité de bug/feedback depuis des IP différentes.
 * Les deux espaces de clés sont séparés, même si une entrée brute ressemble
 * à `compte:<uuid>`. */
export function verifierQuotaCompte(userId: string, maintenant = Date.now()): boolean {
  return verifierQuotaCle(`compte:${userId}`, maintenant);
}

/** IP client pour le quota public. Vercel fournit `x-vercel-forwarded-for`
 * sans reprendre la valeur forgée par le client ; en production, on échoue
 * fermé si cet en-tête de confiance est absent ou invalide. Le repli sur
 * `x-forwarded-for` est réservé au développement local. */
export function adresseIpContact(entetes: Headers): string {
  const ipVercel = entetes.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ?? "";
  if (isIP(ipVercel)) return ipVercel;
  if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
    return "inconnue";
  }
  const ipLocale = entetes.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return isIP(ipLocale) ? ipLocale : "127.0.0.1";
}
