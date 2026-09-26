import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Rafraîchit la session Supabase avant que les Server Components ne s'exécutent.
 * Nécessaire car l'écriture de cookies (requise pour rafraîchir un token expiré)
 * n'est autorisée que depuis un Server Action, un Route Handler, ou ici — jamais
 * depuis un Server Component classique (layout.tsx/page.tsx plantent sinon dès
 * qu'un rafraîchissement est tenté).
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set({ name, value, ...options });
          response = NextResponse.next({ request });
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({ name, value: "", ...options });
          response = NextResponse.next({ request });
          response.cookies.set({ name, value: "", ...options });
        },
      },
    }
  );

  try {
    await supabase.auth.getUser();
  } catch {
    // Cookie de session illisible par @supabase/ssr (ex. "Invalid UTF-8
    // sequence" levé au décodage lors de _recoverAndRefresh/_initialize) —
    // observé en production 2026-08-26 : un cookie sb-* corrompu ou périmé
    // plantait alors TOUT le middleware (MIDDLEWARE_INVOCATION_FAILED, 500
    // sur absolument toutes les pages, y compris /favicon.ico) pour ce seul
    // visiteur, sans aucun moyen de s'en sortir seul à part vider son cache
    // manuellement. On efface les cookies d'auth Supabase pour repartir sur
    // une session propre au prochain chargement, plutôt que de laisser
    // planter la requête.
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.delete(cookie.name);
      }
    }
  }

  return response;
}

export const config = {
  // Les ressources SEO/statiques sont exclues : sans ça, chaque requête sur
  // /robots.txt, /sitemap.xml ou une icône déclenche un aller-retour réseau
  // supabase.auth.getUser() avant la moindre réponse, et pose des cookies
  // sb-* sur des réponses qui devraient rester cachables par le CDN.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|icon.svg|apple-icon.png|sw.js|opengraph-image|twitter-image).*)",
  ],
};
