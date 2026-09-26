import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";
import { createPublicClient } from "@/lib/supabase/public";

/** Revalidation horaire : le classement et les tournois bougent lentement. */
export const revalidate = 3600;

/** Nombre max de joueurs listés — largement au-dessus de l'effectif actuel. */
const MAX_JOUEURS = 5000;

const PAGES_STATIQUES: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" | "yearly" }[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/classement", priority: 0.9, changeFrequency: "daily" },
  { path: "/aide", priority: 0.8, changeFrequency: "monthly" },
  // Pages éditoriales (src/app/(marketing)) — toute nouvelle page publique
  // doit être ajoutée ici, cf. AGENTS.md.
  { path: "/classement-elo-tennis", priority: 0.8, changeFrequency: "monthly" },
  { path: "/equivalence-classement-fft-elo", priority: 0.8, changeFrequency: "monthly" },
  { path: "/trouver-un-partenaire-de-tennis", priority: 0.7, changeFrequency: "monthly" },
  { path: "/tournois-tennis-amateur", priority: 0.7, changeFrequency: "monthly" },
  { path: "/tournaments", priority: 0.7, changeFrequency: "daily" },
  { path: "/signup", priority: 0.6, changeFrequency: "yearly" },
  { path: "/contact", priority: 0.4, changeFrequency: "yearly" },
  { path: "/mentions-legales", priority: 0.2, changeFrequency: "yearly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const maintenant = new Date();
  const supabase = createPublicClient();

  // Joueurs : la RPC get_classement_tennis est security definer, appelable par
  // le rôle anon, et exclut déjà les comptes supprimés (is_deleted) ainsi que
  // les inscrits sans match ni demande de défi récente (delai_sans_match_mois) — cf.
  // src/lib/classement.ts. Un select direct sur sport_profiles ne permettrait
  // pas ce filtrage (public.users n'est pas lisible publiquement).
  const { data: joueurs, error: erreurJoueurs } = await supabase.rpc("get_classement_tennis", {
    p_limit: MAX_JOUEURS,
  });
  if (erreurJoueurs) console.error("[sitemap] joueurs", erreurJoueurs);

  // Seuls les tournois ouverts sont publics : un tournoi privé ne doit pas
  // être exposé aux moteurs, même si la RLS le laisse lire.
  const { data: tournois, error: erreurTournois } = await supabase
    .from("tournaments")
    .select("id, created_at")
    .eq("type", "ouvert");
  if (erreurTournois) console.error("[sitemap] tournois", erreurTournois);

  return [
    ...PAGES_STATIQUES.map((p) => ({
      url: absoluteUrl(p.path),
      lastModified: maintenant,
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
    ...((joueurs ?? []) as { user_id: string }[]).map((j) => ({
      url: absoluteUrl(`/players/${j.user_id}`),
      lastModified: maintenant,
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    ...((tournois ?? []) as { id: string; created_at: string }[]).map((t) => ({
      url: absoluteUrl(`/tournaments/${t.id}`),
      lastModified: new Date(t.created_at),
      changeFrequency: "weekly" as const,
      priority: 0.4,
    })),
  ];
}
