import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import type { User } from "@supabase/supabase-js";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
        set(name: string, value: string, options) {
          cookieStore.set({ name, value, ...options });
        },
        remove(name: string, options) {
          cookieStore.set({ name, value: "", ...options });
        },
      },
    }
  );
}

/**
 * Une seule validation de session par requête. Le layout, la page et les
 * lectures qui revérifient l'identité (distances, fiche joueur) partagent
 * cet appel : sans ça, chaque `getUser()` repart vers Auth. Un cookie
 * illisible dégrade en visiteur anonyme, comme le middleware, plutôt que
 * de répondre 500.
 */
export const utilisateurCourant = cache(async (): Promise<User | null> => {
  try {
    const {
      data: { user },
    } = await (await createClient()).auth.getUser();
    return user;
  } catch {
    return null;
  }
});
