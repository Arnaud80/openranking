import { createClient } from "@supabase/supabase-js";

/**
 * Client Supabase avec la clé service-role : contourne toute RLS. Réservé au
 * code serveur (Server Actions / src/lib), jamais importé depuis un composant
 * "use client" ni exposé au navigateur. Utilisé pour retrouver un compte par
 * email (invitation d'un « non-inscrit » déjà inscrit), lire l'email d'un
 * autre utilisateur pour les notifications (public.users n'est pas lisible
 * publiquement), et anonymiser/bannir un compte à la suppression
 * (src/lib/account.ts) — des opérations que la clé anonyme ne peut pas
 * effectuer. L'invitation d'un vrai non-inscrit n'utilise plus
 * inviteUserByEmail (jeton applicatif + mail Resend, cf. invitations.ts).
 */
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
