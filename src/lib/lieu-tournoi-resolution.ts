/**
 * Résout puis écrit le lieu d'un tournoi. Le navigateur n'envoie pas de
 * latitude : un club du catalogue est relu, un nom ou une ville est géocodé.
 * L'écriture passe par le service-role, trg_protege_lieu_tournoi bloque le reste.
 * Les coordonnées ne sont pas stockées sur le tournoi (la table est publique) :
 * seul le centroïde sert à créer la fiche club, comme sur un profil.
 */

import { assurerClub, chargerClub } from "@/lib/clubs";
import { resoudreLieu, type CommuneTrouvee } from "@/lib/geocodage";
import type { SaisieLieuTournoi } from "@/lib/lieu-tournoi";
import { createAdminClient } from "@/lib/supabase/admin";

export type LieuTournoiPret = {
  ancre: "club" | "commune";
  clubId: string | null;
  club: string | null;
  codePostal: string | null;
  commune: string;
  codeCommune: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type ResultatLieuTournoi =
  | { ok: true; pret: LieuTournoiPret }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

export async function resoudreSaisieLieuTournoi(saisie: SaisieLieuTournoi): Promise<ResultatLieuTournoi> {
  if (saisie.ancre === "club" && "clubId" in saisie) {
    const club = await chargerClub(saisie.clubId);
    if (!club) return { ok: false, erreur: "Ce club n'est plus dans la liste." };
    return {
      ok: true,
      pret: {
        ancre: "club",
        clubId: club.id,
        club: club.nom,
        codePostal: club.codePostal,
        commune: club.commune,
        codeCommune: null,
        latitude: null,
        longitude: null,
      },
    };
  }

  if (saisie.ancre === "club") {
    const resolu = await resoudreLieu({
      ancre: "club",
      nom: saisie.nom,
      codePostal: saisie.codePostal,
      codeCommune: saisie.codeCommune,
    });
    if (!resolu.ok) return resolu;
    return {
      ok: true,
      pret: {
        ancre: "club",
        clubId: null,
        club: resolu.lieu.club,
        codePostal: resolu.lieu.codePostal,
        commune: resolu.lieu.commune,
        codeCommune: resolu.lieu.codeCommune,
        latitude: resolu.lieu.latitude,
        longitude: resolu.lieu.longitude,
      },
    };
  }

  const resolu = await resoudreLieu({
    ancre: "domicile",
    codePostal: saisie.codePostal,
    codeCommune: saisie.codeCommune,
  });
  if (!resolu.ok) return resolu;
  return {
    ok: true,
    pret: {
      ancre: "commune",
      clubId: null,
      club: null,
      codePostal: resolu.lieu.codePostal,
      commune: resolu.lieu.commune,
      codeCommune: resolu.lieu.codeCommune,
      latitude: null,
      longitude: null,
    },
  };
}

/** Pose le lieu sur un tournoi déjà créé par son organisateur. */
export async function ecrireLieuTournoi(
  tournamentId: string,
  organisateurId: string,
  pret: LieuTournoiPret
): Promise<{ ok: true } | { ok: false; erreur: string }> {
  let clubId = pret.clubId;
  let club = pret.club;
  let codePostal = pret.codePostal;
  let commune = pret.commune;

  if (pret.ancre === "club" && !clubId) {
    if (!pret.club || pret.latitude == null || pret.longitude == null || !pret.codeCommune) {
      return { ok: false, erreur: "Ce club ne peut pas être enregistré." };
    }
    const assure = await assurerClub(organisateurId, {
      nom: pret.club,
      codePostal: pret.codePostal,
      commune: pret.commune,
      codeCommune: pret.codeCommune,
      latitude: pret.latitude,
      longitude: pret.longitude,
    });
    if (!assure.ok) return assure;
    clubId = assure.club.id;
    club = assure.club.nom;
    codePostal = assure.club.codePostal;
    commune = assure.club.commune;
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("tournaments")
    .update({
      lieu_ancre: pret.ancre,
      club_id: pret.ancre === "club" ? clubId : null,
      lieu_club: pret.ancre === "club" ? club : null,
      commune,
      code_postal: codePostal,
    })
    .eq("id", tournamentId)
    .eq("organisateur_id", organisateurId);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le lieu du tournoi." };
  return { ok: true };
}
