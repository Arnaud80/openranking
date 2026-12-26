import { createAdminClient } from "@/lib/supabase/admin";
import { echapperHtml, emailTemplate, sendEmail } from "@/lib/email";

/**
 * Communauté WhatsApp Openranking (issue #285, phase 1).
 *
 * Aucune API Meta : l'API Cloud officielle ne pilote pas les communautés et
 * limite ses groupes à 8 participants (compte business vérifié requis).
 * L'invitation part donc par email (Resend, fail-soft comme partout dans
 * email.ts) et le joueur rejoint la communauté en cliquant sur le lien.
 *
 * Ce module est réservé au serveur (Server Actions, routes) : il importe le
 * client admin service-role. Ne jamais l'importer depuis un composant
 * "use client".
 */

/** Origine exacte acceptée pour un lien d'invitation (checklist sécurité :
 * comparaison d'`origin`, jamais un `includes()` de sous-chaîne). */
const ORIGINE_COMMUNAUTE = "https://chat.whatsapp.com";

/**
 * Normalise un lien d'invitation WhatsApp : origine exacte `chat.whatsapp.com`,
 * chemin réduit au code d'invitation, paramètres de tracking et fragment
 * retirés. Retourne null si la valeur n'est pas un lien acceptable.
 */
export function normaliserLienCommunauteWhatsApp(valeur: string | null | undefined): string | null {
  if (!valeur) return null;
  try {
    const url = new URL(valeur.trim());
    if (url.origin !== ORIGINE_COMMUNAUTE) return null;
    if (!/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}

/**
 * Lien de communauté configuré dans `admin_settings.lien_communaute_whatsapp`
 * (null si absent, illisible ou invalide). Lecture via le client admin :
 * ce module ne tourne que côté serveur.
 */
export async function lienCommunauteConfigure(): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("admin_settings")
      .select("valeur")
      .eq("cle", "lien_communaute_whatsapp")
      .maybeSingle();
    if (error) throw error;
    const valeur: unknown = data?.valeur;
    return normaliserLienCommunauteWhatsApp(typeof valeur === "string" ? valeur : null);
  } catch (error) {
    console.error("[whatsapp] lecture du lien de communauté impossible", error);
    return null;
  }
}

/** Email d'invitation à la communauté. Le prénom est échappé (checklist
 * sécurité) ; le lien a déjà été normalisé par l'appelant. */
export function construireInvitationCommunaute(
  prenom: string | null,
  lien: string
): { sujet: string; html: string } {
  const sujet = "Rejoignez la communauté WhatsApp Openranking";
  const salutation = prenom ? `Bonjour ${echapperHtml(prenom)},` : "Bonjour,";
  const messageHtml = `${salutation}<br /><br />Vous avez demandé à recevoir l’invitation à la communauté WhatsApp Openranking : un espace d’échange entre joueurs pour organiser vos matchs, partager des conseils et suivre la vie du site.`;
  const apresCtaHtml = `<p style="font-size: 13px; line-height: 1.5; color: #5b6a61;">Merci de rester courtois : pas de spam, pas de démarchage commercial, pas de partage de coordonnées sans l’accord de leur propriétaire. Vous pouvez quitter la communauté à tout moment depuis WhatsApp, et retirer votre consentement depuis « Mon profil », carte « Notifications ».</p>`;
  return {
    sujet,
    html: emailTemplate(sujet, messageHtml, lien, "Rejoindre la communauté sur WhatsApp", apresCtaHtml),
  };
}

/**
 * Envoie l'invitation à la communauté si le joueur y a consenti et ne l'a pas
 * encore reçue. Fail-soft : ne bloque jamais l'action appelante (connexion,
 * sauvegarde du profil). Le tampon `optin_whatsapp_invite_envoye_at` n'est
 * écrit qu'après un envoi réussi, pour retenter à la prochaine occasion ;
 * il est protégé par `trg_protege_user`, d'où l'écriture via le client admin.
 *
 * Réservé au serveur : l'appelant passe l'utilisateur de la session
 * (`getUser()`), jamais un identifiant fourni par le navigateur.
 */
export async function envoyerInvitationCommunauteSiDue(userId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: profil, error } = await admin
      .from("users")
      .select("email, prenom, is_deleted, optin_whatsapp_communaute, optin_whatsapp_invite_envoye_at")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    if (!profil || profil.is_deleted) return;
    if (!profil.optin_whatsapp_communaute || profil.optin_whatsapp_invite_envoye_at) return;

    const lien = await lienCommunauteConfigure();
    if (!lien) {
      console.warn(
        "[whatsapp] lien_communaute_whatsapp absent ou invalide dans admin_settings : invitation non envoyée"
      );
      return;
    }

    const { sujet, html } = construireInvitationCommunaute(profil.prenom, lien);
    const envoye = await sendEmail(profil.email, sujet, html, false, {
      idempotencyKey: `communaute-whatsapp-${userId}`,
    });
    if (!envoye) return;

    const { error: majError } = await admin
      .from("users")
      .update({ optin_whatsapp_invite_envoye_at: new Date().toISOString() })
      .eq("id", userId);
    if (majError) throw majError;
  } catch (error) {
    console.error("[whatsapp] invitation à la communauté impossible", error);
  }
}
