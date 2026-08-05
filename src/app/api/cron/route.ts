import { NextRequest, NextResponse } from "next/server";
import { runAllBatches } from "@/lib/batch";

export const dynamic = "force-dynamic";

/**
 * Déclenchée par Vercel Cron (cf. vercel.json, exécution horaire) pour faire
 * tourner tous les batchs planifiés (src/lib/batch.ts). Protégée par
 * CRON_SECRET : quand cette variable est définie sur le projet Vercel, Vercel
 * Cron ajoute automatiquement l'en-tête `Authorization: Bearer <CRON_SECRET>`
 * à ses requêtes — c'est à la route de le vérifier elle-même, Vercel ne le
 * fait pas pour nous. Sans CRON_SECRET configurée (dev local), la route reste
 * ouverte : pas de vraie tâche planifiée en local de toute façon, seulement
 * un déclenchement manuel pour tester.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ erreur: "Non autorisé" }, { status: 401 });
  }

  const resultats = await runAllBatches();
  return NextResponse.json({ ok: true, resultats });
}
