"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createChallenge } from "@/lib/challenges";

/**
 * Server Action partagée : envoie un défi à `opponentId` au nom de
 * l'utilisateur connecté. Dans un fichier "use server" dédié (et non inline
 * dans un page.tsx, contrairement à la convention habituelle) pour la même
 * raison que getPlayerProfile (src/lib/player-profile.ts) : PlayerHoverCard
 * est un composant client rendu sur de nombreuses pages (classement, accueil,
 * tournois, /challenges…) et doit pouvoir déclencher l'envoi directement.
 *
 * Volontairement séparée de src/lib/challenges.ts : marquer ce fichier-là
 * "use server" exposerait createChallenge (qui prend un challengerId
 * arbitraire) comme endpoint appelable depuis le navigateur — n'importe qui
 * pourrait alors défier au nom d'un autre joueur. Ici le challenger est
 * toujours l'utilisateur de la session, jamais un paramètre client.
 */
export async function defierJoueur(
  opponentId: string,
  message?: string | null
): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Connectez-vous pour défier un joueur." };
  if (user.id === opponentId) return { ok: false, erreur: "Vous ne pouvez pas vous défier vous-même." };

  try {
    await createChallenge({ challengerId: user.id, opponentId, sport: "tennis", message });
    // Les encarts qui comptent/listent les défis (carte "Mes défis" de
    // l'accueil, page /challenges) sont rendus côté serveur : sans cette
    // invalidation, un défi lancé depuis la carte de survol n'apparaîtrait
    // qu'au prochain chargement complet. Le composant client complète avec
    // un router.refresh() pour re-rendre la page en cours.
    revalidatePath("/");
    revalidatePath("/challenges");
    return { ok: true };
  } catch (error) {
    // .message d'abord : une erreur Supabase/PostgREST est un objet plain
    // {message, ...}, pas une instance d'Error (cf. AGENTS.md, erreurMessage).
    const libelle =
      error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "Impossible d'envoyer le défi.";
    return { ok: false, erreur: libelle };
  }
}
