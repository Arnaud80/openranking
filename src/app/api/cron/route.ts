import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runAllBatches } from "@/lib/batch";

export const dynamic = "force-dynamic";

/** Comparaison à temps constant de deux chaînes (évite un oracle temporel sur
 * le secret cron). Renvoie false si les longueurs diffèrent. */
function comparaisonConstante(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Déclenchée par Vercel Cron (cf. vercel.json, exécution quotidienne) pour
 * faire tourner tous les batchs planifiés (src/lib/batch.ts). Protégée par
 * CRON_SECRET : quand cette variable est définie sur le projet Vercel, Vercel
 * Cron ajoute automatiquement l'en-tête `Authorization: Bearer <CRON_SECRET>`
 * à ses requêtes — c'est à la route de le vérifier elle-même, Vercel ne le
 * fait pas pour nous. Sans CRON_SECRET configurée (dev local), la route reste
 * ouverte : pas de vraie tâche planifiée en local de toute façon, seulement
 * un déclenchement manuel pour tester.
 *
 * `?dryRun=1` fait tourner les six batchs sans aucune écriture réelle ni
 * aucun email réel (cf. src/lib/batch.ts) — permet de tester un
 * déclenchement manuel en préprod comme en prod sans toucher aux vraies
 * données ni spammer de vrais utilisateurs. Vercel Cron lui-même n'appelle
 * jamais la route avec ce paramètre, donc l'exécution planifiée reste
 * toujours réelle.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const enProduction = process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";

  // Fail-closed : hors développement local, la route refuse de tourner si
  // CRON_SECRET n'est pas configurée (faille M2 : sans ce garde, la route
  // devenait monde-callable et déclenchait des mutations + emails de masse).
  if (enProduction && !cronSecret) {
    return NextResponse.json({ erreur: "CRON_SECRET non configurée" }, { status: 503 });
  }

  const header = request.headers.get("authorization") ?? "";
  if (cronSecret && !comparaisonConstante(header, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ erreur: "Non autorisé" }, { status: 401 });
  }

  // Version effective de la fonction, visible uniquement dans les logs serveur.
  if (process.env.VERCEL_ENV === "production") {
    console.info("[cron] Node.js", process.version);
  }

  const dryRun = request.nextUrl.searchParams.get("dryRun") === "1";
  const { resultats } = await runAllBatches(dryRun);
  return NextResponse.json({ ok: true, dryRun, resultats });
}
