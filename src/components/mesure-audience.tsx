"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { mesureRefusee, urlMesuree } from "@/lib/mesure-audience";

/** Mesure Vercel en production seulement. La préprod et le local ne comptent
 * pas. Une visite refusée sur cet appareil, ou une adresse qui contient un
 * jeton, n'est pas envoyée à Vercel. */
export function MesureAudience() {
  return (
    <Analytics
      mode="production"
      beforeSend={(event: BeforeSendEvent) => {
        if (mesureRefusee()) return null;
        const url = urlMesuree(event.url);
        if (!url) return null;
        return { ...event, url };
      }}
    />
  );
}
