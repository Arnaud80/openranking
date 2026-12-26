/**
 * Écriture du lieu de jeu. Le joueur ne peut pas poser lui-même l'ancre ni
 * les coordonnées (`trg_protege_user`) : seul le service-role le fait, après
 * résolution serveur. L'appelant doit déjà avoir vérifié que `userId` est
 * l'utilisateur de la session (ou le compte tout juste créé au callback).
 */

import { revalidatePath } from "next/cache";
import { assurerClub, chargerClub } from "@/lib/clubs";
import { resoudreLieu, type CommuneTrouvee, type SaisieLieu } from "@/lib/geocodage";
import { cleNomClub, type AncreGeo } from "@/lib/geo";
import { createAdminClient } from "@/lib/supabase/admin";

export type LieuEnregistre = {
  ancre: AncreGeo;
  club: string | null;
  clubId: string | null;
  codePostal: string | null;
  codeCommune: string | null;
  commune: string;
};

export type ResultatLieuJoueur =
  | { ok: true; lieu: LieuEnregistre }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

export type ResultatSaisieLieu =
  | { ok: true; commune?: string; codeCommune?: string }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

/** Contrôle le lieu sans l'écrire. Sert avant `signUp()`, quand il n'y a pas encore de compte. */
export async function verifierSaisieLieu(saisie: SaisieLieu): Promise<ResultatSaisieLieu> {
  if (!saisie || typeof saisie !== "object" || (saisie.ancre !== "club" && saisie.ancre !== "domicile")) return { ok: false, erreur: "Indiquez votre club ou votre ville." };
  if (saisie.ancre === "club" && "clubId" in saisie) {
    const club = await chargerClub(saisie.clubId);
    if (!club) return { ok: false, erreur: "Ce club n'est plus dans la liste." };
    return { ok: true };
  }
  const resolu = await resoudreLieu(saisie);
  if (!resolu.ok) return resolu;
  if (resolu.lieu.ancre === "club" && resolu.lieu.club) {
    const { data, error } = await createAdminClient().rpc("verifier_club_lieu", {
      p_nom: cleNomClub(resolu.lieu.club), p_code: resolu.lieu.codeCommune, p_commune: resolu.lieu.commune,
    });
    if (error) return { ok: false, erreur: "La vérification du club est indisponible. Réessayez." };
    if (data) return { ok: false, erreur: data as string };
  }
  return {
    ok: true,
    commune: resolu.lieu.commune,
    codeCommune: resolu.lieu.codeCommune,
  };
}

export async function ecrireLieuDuJoueur(userId: string, saisie: SaisieLieu): Promise<ResultatLieuJoueur> {
  if (!saisie || typeof saisie !== "object" || (saisie.ancre !== "club" && saisie.ancre !== "domicile")) {
    return { ok: false, erreur: "Le club ou la ville est obligatoire." };
  }

  const admin = createAdminClient();

  if (saisie.ancre === "club" && "clubId" in saisie) {
    const club = await chargerClub(saisie.clubId);
    if (!club) return { ok: false, erreur: "Ce club n'est plus dans la liste." };
    const { error } = await admin
      .from("users")
      .update({
        ancre_geo: "club",
        club: club.nom,
        club_id: club.id,
        code_postal: club.codePostal,
        commune: club.commune,
        latitude: club.latitude,
        longitude: club.longitude,
      })
      .eq("id", userId);
    if (error) return { ok: false, erreur: "Impossible d'enregistrer le lieu de jeu." };
    invaliderPagesLieu();
    return {
      ok: true,
      lieu: {
        ancre: "club",
        club: club.nom,
        clubId: club.id,
        codePostal: club.codePostal,
        codeCommune: club.codeCommune ?? null,
        commune: club.commune,
      },
    };
  }

  const resolu = await resoudreLieu(saisie);
  if (!resolu.ok) return resolu;
  const lieu = resolu.lieu;
  let clubId: string | null = null;
  let codeCommuneClub: string | null = null;
  let nomClub = lieu.club;
  let codePostal = lieu.codePostal;
  let commune = lieu.commune;
  let latitude = lieu.latitude;
  let longitude = lieu.longitude;
  if (lieu.ancre === "club" && lieu.club) {
    const assure = await assurerClub(userId, {
      nom: lieu.club,
      codePostal: lieu.codePostal,
      commune: lieu.commune,
      codeCommune: lieu.codeCommune,
      latitude: lieu.latitude,
      longitude: lieu.longitude,
    });
    if (!assure.ok) return assure;
    clubId = assure.club.id;
    codeCommuneClub = assure.club.codeCommune ?? null;
    nomClub = assure.club.nom;
    codePostal = assure.club.codePostal;
    commune = assure.club.commune;
    latitude = assure.club.latitude;
    longitude = assure.club.longitude;
  }
  const { error } = await admin
    .from("users")
    .update({
      ancre_geo: lieu.ancre,
      club: nomClub,
      club_id: clubId,
      code_postal: codePostal,
      commune,
      latitude,
      longitude,
    })
    .eq("id", userId);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le lieu de jeu." };
  invaliderPagesLieu();
  return {
    ok: true,
    lieu: { ancre: lieu.ancre, club: nomClub, clubId, codePostal, codeCommune: codeCommuneClub, commune },
  };
}

function invaliderPagesLieu() {
  revalidatePath("/");
  revalidatePath("/profile");
  revalidatePath("/players/[id]", "page");
}
