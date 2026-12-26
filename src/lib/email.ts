import { createAdminClient } from "@/lib/supabase/admin";
import packageJson from "../../package.json";
import { sendPush, type ResultatPush } from "@/lib/push";

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM = "Openranking <no-reply@openranking.fr>";

/**
 * Envoi best-effort : n'échoue jamais l'appelant, l'email étant secondaire à
 * l'action métier (défi/score déjà enregistré en base à ce stade). Sans
 * RESEND_API_KEY configurée (ex. dev local), se contente de logger — cf.
 * .env.example.
 *
 * `dryRun` (utilisé par le batch planifié, src/lib/batch.ts, via
 * `?dryRun=1` sur `/api/cron`) court-circuite l'envoi réel de la même façon
 * qu'une clé absente, mais indépendamment de `RESEND_API_KEY` — sert à tester
 * le batch en préprod ou en prod sans spammer de vrais utilisateurs pendant
 * que les autres écritures (cf. les `dryRun` équivalents dans
 * challenges.ts/matches.ts/tournaments.ts) sont, elles aussi, simulées.
 *
 * `options` (ajouté pour le formulaire de contact, /contact) : `replyTo` pose
 * l'adresse de réponse (celle de l'expéditeur du formulaire, ou celle d'un
 * joueur via `notifierJoueur`), `attachments` des pièces jointes en base64 nu
 * (format de l'API Resend). Le retour booléen (`true` = envoyé ou dry-run)
 * permet à ce même formulaire d'afficher un échec plutôt que de perdre un
 * message en silence — les notifications existantes continuent d'ignorer ce
 * retour, le comportement fail-soft est inchangé. `replyTo` passe par
 * `adresseReponse` : une adresse vide ou qui n'en est plus une après retrait
 * des retours à la ligne n'est pas mise dans l'en-tête.
 */
async function envoyerEmailBrut(
  to: string | null | undefined,
  subject: string,
  html: string,
  dryRun = false,
  options?: { replyTo?: string; attachments?: { filename: string; content: string }[]; idempotencyKey?: string }
): Promise<boolean> {
  if (!to) return false;
  if (dryRun) {
    console.log(`[email:dry-run] envoi simulé (aucun email réel) : "${subject}" -> ${to}`);
    return true;
  }
  if (!RESEND_API_KEY) {
    console.warn(`[email] RESEND_API_KEY absente, email non envoyé : "${subject}" -> ${to}`);
    return false;
  }
  const replyTo = adresseReponse(options?.replyTo);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}) },
      body: JSON.stringify({
        from: FROM,
        to,
        subject,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(options?.attachments?.length ? { attachments: options.attachments } : {}),
      }),
    });
    if (!res.ok) {
      console.error(`[email] échec envoi Resend (${res.status}) :`, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] échec envoi Resend :", err);
    return false;
  }
}

/** Envoi technique (rapport/contact), indépendant des préférences joueur. */
export const sendEmail = envoyerEmailBrut;

/** Les invitations peuvent désormais viser une adresse rattachée à un compte.
 * Applique les deux préférences du compte avant tout envoi. */
export async function sendPlayerEmail(
  to: string | null | undefined, subject: string, html: string, dryRun = false
): Promise<boolean> {
  if (!to) return false;
  try {
    const admin = createAdminClient();
    const motif = to.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
    const { data, error } = await admin.from("users")
      .select("id,is_deleted,notifications_email,notifications_push").ilike("email", motif).limit(1).maybeSingle();
    if (error) throw error;
    if (!data) return envoyerEmailBrut(to, subject, html, dryRun);
    if (data.is_deleted) return true;
    let pushOk = !data.notifications_push;
    if (data.notifications_push) {
      // Tous les appelants utilisent emailTemplate : premier lien = bouton métier.
      const href = html.match(/<a href="([^"]+)"/i)?.[1];
      const message = html.match(/<p style="font-size: 15px; line-height: 1.5;">([\s\S]*?)<\/p>/i)?.[1];
      if (href && message) {
        const push = await sendPush(data.id, { sujet: subject, messageHtml: message, url: href }, dryRun);
        pushOk = push.echecs === 0;
      }
    }
    const emailOk = !data.notifications_email || await envoyerEmailBrut(to, subject, html, dryRun);
    return emailOk && pushOk;
  } catch (error) {
    console.error("[notification] préférences indisponibles, envoi suspendu", error);
    return false;
  }
}

/**
 * Email d'un utilisateur : public.users n'est lisible qu'en `auth.uid() =
 * id` (cf. schema.sql), donc illisible pour un tiers avec le client
 * standard. Le client admin (service-role) contourne cette RLS — même
 * pattern que inviteByEmail dans tournaments.ts, réservé au code serveur.
 */
export type ContenuNotification = {
  sujet: string;
  titre: string;
  messageHtml: string;
  url: string;
  cta: string;
  apresCtaHtml?: string;
  /**
   * Reply-To = email de connexion de ce joueur, lu ici par `getUserEmail`.
   * La phrase « Répondre à cet email… » est ajoutée au corps de l'e-mail
   * seulement. La notification du téléphone garde `messageHtml` tel quel.
   */
  reponseA?: { userId: string; nom: string };
};

const EMAIL_ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Adresse utilisable en Reply-To. Les retours à la ligne sont retirés
 * (injection d'en-tête). Une adresse vide, trop longue, ou qui n'en est plus
 * une après ce retrait, ne produit aucun en-tête.
 */
export function adresseReponse(email: string | null | undefined): string | undefined {
  if (!email) return undefined;
  const nettoyee = email.replace(/[\r\n]/g, "").trim();
  if (!nettoyee || nettoyee.length > 254 || !EMAIL_ADRESSE.test(nettoyee)) return undefined;
  return nettoyee;
}

/** Phrase ajoutée au corps quand un Reply-To joueur est réellement posé. */
export function phraseReponseJoueur(nom: string): string {
  return ` Répondre à cet email écrit à ${echapperHtml(nom)}.`;
}

/**
 * Corps d'e-mail et Reply-To. Sans adresse valide, le message reste tel quel
 * et aucun en-tête n'est ajouté.
 */
export function preparerReponse(
  messageHtml: string,
  email: string | null | undefined,
  nom: string
): { messageHtml: string; replyTo?: string } {
  const replyTo = adresseReponse(email);
  if (!replyTo) return { messageHtml };
  return { messageHtml: `${messageHtml}${phraseReponseJoueur(nom)}`, replyTo };
}

export type ResultatNotification = { emailOk: boolean; push: ResultatPush; emailIgnore: boolean; pushIgnore: boolean };

/**
 * E-mail + notification du téléphone pour un compte inscrit. L'e-mail part
 * comme avant. La notification reprend l'objet et la phrase courte (pas le
 * message personnel, qui reste dans `apresCtaHtml`). Un joueur sans
 * abonnement ne reçoit que l'e-mail. L'échec d'un canal n'empêche pas l'autre.
 */
export async function notifierJoueur(
  userId: string,
  contenu: ContenuNotification,
  dryRun = false,
  canaux: { email?: boolean; push?: boolean; idempotencyKey?: string } = {}
): Promise<ResultatNotification> {
  let preferences: { email: string | null; notifications_email: boolean; notifications_push: boolean; is_deleted: boolean };
  try {
    const { data, error } = await createAdminClient().from("users")
      .select("email,notifications_email,notifications_push,is_deleted").eq("id", userId).single();
    if (error || !data) throw error ?? new Error("Compte introuvable");
    preferences = data;
  } catch (error) {
    console.error("[notification] lecture des préférences", error);
    return { emailOk: false, push: {envoyes: 0, echecs: 1, abonnes: 0}, emailIgnore: false, pushIgnore: false };
  }
  const emailIgnore = preferences.is_deleted || !preferences.notifications_email || !preferences.email || canaux.email === false;
  const pushIgnore = preferences.is_deleted || !preferences.notifications_push || canaux.push === false;
  const emailReponse = contenu.reponseA ? await getUserEmail(contenu.reponseA.userId) : null;
  const reponse = preparerReponse(contenu.messageHtml, emailReponse, contenu.reponseA?.nom ?? "");
  const html = emailTemplate(
    contenu.titre,
    reponse.messageHtml,
    contenu.url,
    contenu.cta,
    contenu.apresCtaHtml ?? ""
  );
  const emailOk = !emailIgnore && await envoyerEmailBrut(preferences.email, contenu.sujet, html, dryRun, { replyTo: reponse.replyTo, idempotencyKey: canaux.idempotencyKey });
  let push: ResultatPush = { envoyes: 0, echecs: 0, abonnes: 0 };
  try {
    if (!pushIgnore) push = await sendPush(
      userId,
      { sujet: contenu.sujet, messageHtml: contenu.messageHtml, url: contenu.url },
      dryRun
    );
  } catch (err) {
    console.error("[push] échec inattendu :", err);
    push = { envoyes: 0, echecs: 1, abonnes: 0 };
  }
  return { emailOk, push, emailIgnore, pushIgnore };
}

export async function getUserEmail(userId: string): Promise<string | null> {
  const admin = createAdminClient();
  // Source d'identité = auth.users, jamais la copie public.users.email qu'un
  // client pouvait autrefois modifier. La RPC est réservée au service-role.
  const { data, error } = await admin.rpc("email_auth_pour_utilisateur", { p_user_id: userId });
  if (error) {
    console.error("[email] lecture de l'email Auth :", error.message);
    return null;
  }
  return typeof data === "string" && data ? data : null;
}

/**
 * Inverse de getUserEmail : retrouve un compte actif à partir d'une adresse
 * (invitation d'un « non-inscrit » qui l'est déjà). `ilike` pour absorber
 * une casse différente de celle stockée ; les jokers LIKE (`%`, `_`) de
 * l'adresse sont échappés. Service-role : public.users n'est pas lisible
 * autrement.
 */
export async function findUserByEmail(
  email: string
): Promise<{ id: string; is_deleted: boolean } | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("compte_par_email_auth", { p_email: email });
  if (error) {
    // Fail closed : en cas de doute, ne pas retomber sur le parcours
    // « non-inscrit » qui enverrait une invitation à un compte existant.
    throw error;
  }
  const compte = Array.isArray(data) ? data[0] : data;
  return compte ?? null;
}

/**
 * Échappe les caractères HTML d'une valeur contrôlée par l'utilisateur avant
 * de l'interpoler dans le HTML d'un email (faille H6). Sans ça, un pseudo/nom/
 * nom de tournoi tel que `<a href="https://evil">…</a>` était injecté brut dans
 * un email envoyé depuis no-reply@openranking.fr — phishing haute-crédibilité.
 * À appliquer à toute donnée saisie par un utilisateur ; le balisage voulu du
 * template (ex. `<strong>`) est ajouté APRÈS l'échappement, autour de la valeur.
 */
export function echapperHtml(valeur: string | null | undefined): string {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Encadré "message personnel" à passer en 5e argument de `emailTemplate`
 * (après le CTA), jamais concaténé dans `messageHtml`. Gmail replie tout ce
 * qui suit un bloc à bordure gauche (il le prend pour une citation) derrière
 * « … » : si le bouton est après, il disparaît. Pas de `border-left` pour la
 * même raison. Renvoie une chaîne vide s'il n'y a pas de message.
 *
 * Le message et le nom de son auteur sont saisis par un utilisateur : ils
 * passent obligatoirement par echapperHtml (cf. AGENTS.md, checklist
 * sécurité), et les retours à la ligne sont convertis en <br> après
 * échappement — jamais avant, sinon la balise insérée serait ré-échappée.
 */
export function blocMessagePersonnel(message: string | null, auteur: string): string {
  if (!message) return "";
  const corps = echapperHtml(message).replace(/\n/g, "<br>");
  return `<div style="margin-top: 16px; padding: 12px 14px; background: #f4f6f4; border-radius: 6px; font-size: 14px; line-height: 1.5; color: #1a1a1a;">
    <div style="font-size: 12px; color: #666; margin-bottom: 4px;">Message de ${echapperHtml(auteur)}</div>
    ${corps}
  </div>`;
}

/** Gabarit HTML partagé par toutes les notifications applicatives. `titre` et
 * `ctaLabel` sont du texte d'affichage (jamais du HTML voulu) : ils sont
 * échappés ici, ce qui couvre les cas où un nom de joueur y figure. `messageHtml`
 * contient du balisage voulu (`<strong>`) : ses valeurs utilisateur doivent être
 * échappées par l'appelant via echapperHtml avant interpolation.
 * `apresCtaHtml` (message personnel) est rendu APRÈS le bouton : Gmail masque
 * souvent ce qui suit un encadré, jamais ce qui le précède. */
export function emailTemplate(
  titre: string,
  messageHtml: string,
  ctaHref: string,
  ctaLabel: string,
  apresCtaHtml = ""
): string {
  return `<div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a1a;">
  <h1 style="font-size: 20px; margin-bottom: 12px;">${echapperHtml(titre)}</h1>
  <p style="font-size: 15px; line-height: 1.5;">${messageHtml}</p>
  <p style="margin-top: 24px;">
    <a href="${encodeURI(ctaHref)}" style="display:inline-block; background:#1c3d2e; color:#fff; padding:10px 20px; border-radius:8px; text-decoration:none; font-weight:600;">${echapperHtml(ctaLabel)}</a>
  </p>
  ${apresCtaHtml}
  <p style="margin-top: 32px; font-size: 12px; color: #888;">Openranking v${packageJson.version} — classement ELO communautaire, mixte, gratuit et transparent.</p>
  <p style="margin-top: 8px; font-size: 12px; color: #888;">Soutenir le projet : <a href="https://ko-fi.com/openranking" target="_blank" rel="noopener noreferrer" style="color:#1c3d2e;">☕ Payer un café</a></p>
</div>`;
}
