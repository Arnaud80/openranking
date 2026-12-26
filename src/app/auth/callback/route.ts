import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { lieuDepuisMetadonnees } from "@/lib/lieu-inscription";
import { ecrireLieuDuJoueur } from "@/lib/lieu-joueur";
import { raisonProfilIncomplet } from "@/lib/profil-complet";
import { cheminInterneSur } from "@/lib/safe-redirect";
import { envoyerInvitationCommunauteSiDue } from "@/lib/whatsapp-communaute";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // `next` validé : seul un chemin interne est accepté (cf. faille M1, open
  // redirect). `${origin}${next}` avec un `next` non validé permettait
  // `?next=@evil.com` -> `https://openranking.fr@evil.com` (hôte = evil.com).
  const next = cheminInterneSur(searchParams.get("next"));

  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (code) {
    try {
      const supabase = await createClient(headers);
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const lieuInscription = lieuDepuisMetadonnees(user.user_metadata);
          if (lieuInscription) {
            const { data: deja } = await supabase
              .from("users")
              .select("ancre_geo")
              .eq("id", user.id)
              .maybeSingle();
            if (deja && deja.ancre_geo !== "club" && deja.ancre_geo !== "domicile") {
              const ecrit = await ecrireLieuDuJoueur(user.id, lieuInscription);
              if (!ecrit.ok) console.error("[inscription] lieu non appliqué", ecrit.erreur);
            }
          }
          // Invitation à la communauté WhatsApp si le joueur y a consenti à
          // l'inscription (issue #285) — fail-soft, ne bloque jamais le login.
          await envoyerInvitationCommunauteSiDue(user.id);
          const { data: profil } = await supabase
            .from("users")
            .select("prenom, nom, sexe, ancre_geo")
            .eq("id", user.id)
            .maybeSingle();
          if (raisonProfilIncomplet(profil)) {
            const dest =
              next === "/profile" || next.startsWith("/profile?")
                ? "/profile"
                : `/profile?next=${encodeURIComponent(next)}`;
            return NextResponse.redirect(`${origin}${dest}`, { headers });
          }
        }
        return NextResponse.redirect(`${origin}${next}`, { headers });
      }
    } catch {
      // Échange PKCE impossible (ex: lien de confirmation ouvert dans un
      // navigateur différent de celui qui a initié l'inscription, donc sans
      // le code_verifier attendu) — on retombe sur la redirection d'erreur
      // ci-dessous plutôt que de laisser planter la route.
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`, { headers });
}
