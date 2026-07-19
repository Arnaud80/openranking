import { createClient } from "@supabase/supabase-js";

/**
 * Client Supabase avec la clé service-role : contourne toute RLS. Réservé au
 * code serveur (Server Actions / src/lib), jamais importé depuis un composant
 * "use client" ni exposé au navigateur. Aujourd'hui utilisé uniquement pour
 * inviter par email un joueur non encore inscrit (auth.admin.inviteUserByEmail),
 * une opération que la clé anonyme ne peut pas effectuer.
 */
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
