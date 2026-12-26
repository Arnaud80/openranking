import { createAdminClient } from "@/lib/supabase/admin";
import { payloadNotification } from "@/lib/push-payload";
import { normaliserEndpointPush } from "@/lib/push-endpoint";

const SUJET_VAPID = "mailto:contact@openranking.fr";

export type ResultatPush = { envoyes: number; echecs: number; abonnes: number };

type WebPush = {
  setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
  sendNotification: (
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options?: { TTL?: number; timeout?: number }
  ) => Promise<unknown>;
};

async function clientWebPush(): Promise<WebPush> {
  const mod = (await import("web-push")) as { default?: WebPush } & WebPush;
  return mod.default ?? mod;
}

/**
 * Envoie une notification aux navigateurs abonnés de ce joueur. Même posture
 * que l'e-mail : un échec est journalisé, jamais remonté à l'action métier.
 * 404/410 = abonnement mort, la ligne est retirée. `dryRun` n'écrit rien.
 */
export async function sendPush(
  userId: string,
  contenu: { sujet: string; messageHtml: string; url: string },
  dryRun = false
): Promise<ResultatPush> {
  const vide = { envoyes: 0, echecs: 0, abonnes: 0 };
  const payload = payloadNotification(contenu.sujet, contenu.messageHtml, contenu.url);
  if (!payload) {
    console.error("[push] notification ignorée, URL invalide :", contenu.url);
    return vide;
  }
  if (dryRun) {
    console.log(`[push:dry-run] envoi simulé : "${payload.titre}" -> ${userId} ${payload.url}`);
    return vide;
  }

  const admin = createAdminClient();
  const { data: joueur, error: joueurError } = await admin
    .from("users")
    .select("is_deleted,notifications_push")
    .eq("id", userId)
    .maybeSingle();
  if (joueurError) {
    console.error("[push] lecture du joueur :", joueurError.message);
    return { ...vide, echecs: 1 };
  }
  if (!joueur || joueur.is_deleted || !joueur.notifications_push) return vide;

  const { data: abonnements, error } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId)
    .limit(10);
  if (error) {
    console.error("[push] lecture des abonnements :", error.message);
    return { ...vide, echecs: 1 };
  }
  const lignes = abonnements ?? [];
  if (lignes.length === 0) return vide;

  const clePublique = process.env.VAPID_PUBLIC_KEY;
  const clePrivee = process.env.VAPID_PRIVATE_KEY;
  if (!clePublique || !clePrivee) {
    console.warn(`[push] clés absentes, notification non envoyée : "${payload.titre}" -> ${userId}`);
    return { envoyes: 0, echecs: lignes.length, abonnes: lignes.length };
  }

  const webpush = await clientWebPush();
  webpush.setVapidDetails(SUJET_VAPID, clePublique, clePrivee);
  const corps = JSON.stringify(payload);
  let envoyes = 0;
  let echecs = 0;
  for (const ligne of lignes) {
    // Defense-in-depth pour les lignes enregistrées avant l'allowlist : une
    // ancienne valeur ne doit jamais devenir une cible SSRF au moment d'envoyer.
    // C'est l'URL normalisée, pas la chaîne brute lue en base, qui est transmise
    // au legacy url.parse de web-push.
    const endpoint = normaliserEndpointPush(ligne.endpoint);
    if (!endpoint) {
      echecs++;
      console.error(`[push] endpoint refusé par l'allowlist pour ${userId}`);
      continue;
    }
    try {
      await webpush.sendNotification(
        { endpoint, keys: { p256dh: ligne.p256dh, auth: ligne.auth } },
        corps,
        { TTL: 60 * 60 * 24, timeout: 10_000 }
      );
      envoyes++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", ligne.id);
      } else {
        echecs++;
        console.error(`[push] échec (${status ?? "?"}) pour ${userId} :`, err);
      }
    }
  }
  return { envoyes, echecs, abonnes: lignes.length };
}
