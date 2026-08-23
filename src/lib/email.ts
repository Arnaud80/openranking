import { createAdminClient } from "@/lib/supabase/admin";
import packageJson from "../../package.json";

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
 */
export async function sendEmail(
  to: string | null | undefined,
  subject: string,
  html: string,
  dryRun = false
) {
  if (!to) return;
  if (dryRun) {
    console.log(`[email:dry-run] envoi simulé (aucun email réel) : "${subject}" -> ${to}`);
    return;
  }
  if (!RESEND_API_KEY) {
    console.warn(`[email] RESEND_API_KEY absente, email non envoyé : "${subject}" -> ${to}`);
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to, subject, html }),
    });
    if (!res.ok) console.error(`[email] échec envoi Resend (${res.status}) :`, await res.text());
  } catch (err) {
    console.error("[email] échec envoi Resend :", err);
  }
}

/**
 * Email d'un utilisateur : public.users n'est lisible qu'en `auth.uid() =
 * id` (cf. schema.sql), donc illisible pour un tiers avec le client
 * standard. Le client admin (service-role) contourne cette RLS — même
 * pattern que inviteByEmail dans tournaments.ts, réservé au code serveur.
 */
export async function getUserEmail(userId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin.from("users").select("email").eq("id", userId).single();
  return data?.email ?? null;
}

/** Gabarit HTML partagé par toutes les notifications applicatives. */
export function emailTemplate(titre: string, messageHtml: string, ctaHref: string, ctaLabel: string): string {
  return `<div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a1a;">
  <h1 style="font-size: 20px; margin-bottom: 12px;">${titre}</h1>
  <p style="font-size: 15px; line-height: 1.5;">${messageHtml}</p>
  <p style="margin-top: 24px;">
    <a href="${ctaHref}" style="display:inline-block; background:#1c3d2e; color:#fff; padding:10px 20px; border-radius:8px; text-decoration:none; font-weight:600;">${ctaLabel}</a>
  </p>
  <p style="margin-top: 32px; font-size: 12px; color: #888;">Openranking v${packageJson.version} — classement ELO communautaire, mixte, gratuit et transparent.</p>
</div>`;
}
