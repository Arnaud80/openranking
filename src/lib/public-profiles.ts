import { createClient } from "@/lib/supabase/server";

export type PublicProfile = {
  id: string;
  pseudo: string;
  prenom: string | null;
  nom: string | null;
  club: string | null;
  classement_federal: string | null;
};

/**
 * Pseudo/prénom/nom/club/classement fédéral de plusieurs utilisateurs, y
 * compris des tiers — via la RPC get_public_profiles (security definer, cf.
 * supabase/schema.sql), seule façon de lire ces champs pour quelqu'un
 * d'autre que soi-même puisque public.users est verrouillée en lecture à
 * `auth.uid() = id`. Une jointure imbriquée classique
 * (`users(pseudo, prenom, nom)`) sur un tiers renvoie systématiquement null
 * et ne doit plus être utilisée pour afficher le nom d'un
 * organisateur/participant/adversaire/joueur du classement.
 */
export async function getPublicProfiles(userIds: (string | null | undefined)[]): Promise<Map<string, PublicProfile>> {
  const uniqueIds = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) return new Map();

  const supabase = createClient();
  const { data } = await supabase.rpc("get_public_profiles", { p_user_ids: uniqueIds });
  return new Map((data ?? []).map((p: PublicProfile) => [p.id, p]));
}
