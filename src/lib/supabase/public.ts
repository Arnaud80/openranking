import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * Client Supabase anonyme, SANS cookies — troisième client du projet, à côté
 * de `server.ts` (Server Components / Server Actions, basé cookies) et
 * `client.ts` (navigateur).
 *
 * Raison d'être : `server.ts` appelle `cookies()`, ce qui bascule
 * automatiquement en rendu dynamique toute route qui l'utilise. `sitemap.ts`
 * doit pouvoir être généré statiquement puis revalidé, sans quoi il serait
 * recalculé (et donc requêterait Supabase) à chaque passage de crawler.
 *
 * À réserver aux lectures publiques hors session utilisateur : ce client ne
 * porte aucune identité, donc toute RLS `auth.uid()` le voit comme anonyme.
 */
export function createPublicClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
