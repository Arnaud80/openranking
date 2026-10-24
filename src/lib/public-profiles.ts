import { createClient } from "@/lib/supabase/server";

export type PublicProfile = {
  id: string;
  pseudo: string;
  prenom: string | null;
  nom: string | null;
  club: string | null;
  classement_federal: string | null;
  avatar_url: string | null;
  sexe: "F" | "M" | null;
  preference_mixite: "peu_importe" | "non_mixte";
  email: string | null;
  telephone: string | null;
  whatsapp: string | null;
  facebook: string | null;
  contact_prefere: "email" | "telephone" | "whatsapp" | "facebook" | null;
  is_deleted: boolean;
  /** Commune du lieu de jeu. Publique, y compris pour une ancre domicile. */
  commune: string | null;
  /** 'club' | 'domicile', ou null si le joueur n'a pas d'ancre (un club texte hérité reste possible). */
  ancre_geo: "club" | "domicile" | null;
};

/**
 * Pseudo/prénom/nom/club/classement fédéral/coordonnées de contact de
 * plusieurs utilisateurs, y compris des tiers — via la RPC
 * get_public_profiles (security definer, cf. supabase/schema.sql), seule
 * façon de lire ces champs pour quelqu'un d'autre que soi-même puisque
 * public.users est verrouillée en lecture à `auth.uid() = id`. Une jointure
 * imbriquée classique (`users(pseudo, prenom, nom)`) sur un tiers renvoie
 * systématiquement null et ne doit plus être utilisée pour afficher le nom
 * d'un organisateur/participant/adversaire/joueur du classement.
 *
 * email/telephone/whatsapp/facebook/contact_prefere reviennent `null` pour
 * un appelant non connecté — c'est la RPC elle-même qui les masque
 * (gated sur auth.uid()), pas une absence de données ; voir le commentaire
 * sur get_public_profiles dans schema.sql.
 */
export async function getPublicProfiles(userIds: (string | null | undefined)[]): Promise<Map<string, PublicProfile>> {
  const uniqueIds = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) return new Map();

  const supabase = (await createClient());
  const { data } = await supabase.rpc("get_public_profiles", { p_user_ids: uniqueIds });
  return new Map((data ?? []).map((p: PublicProfile) => [p.id, p]));
}
