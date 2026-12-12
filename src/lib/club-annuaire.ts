import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_CLUB, type AdresseClub, type InformationsClub } from "@/lib/club-fiche";

export type FicheClubPublique = {
  id: string; nom: string; commune: string; code_commune: string | null; code_postal: string | null; adresse: AdresseClub | null;
  informations: InformationsClub; updated_at: string; updated_by: string | null; revision: number;
  edition_suspendue: boolean; latitude:number; longitude:number;
};
// Liste explicite : ni historique ni restrictions ni signalements dans les lectures publiques.
const COLONNES = "id,nom,commune,code_commune,code_postal,adresse,informations,updated_at,updated_by,revision,edition_suspendue,latitude,longitude";
export const CLUBS_PAR_PAGE = 24;
export type FiltresClubs = { surface?:string; rayon?:number|null; tri?:"nom"|"nom_desc"|"distance"|"distance_desc" };
export async function listerFichesClubs(q = "", page = 1, filtres:FiltresClubs = {}) {
  const {utilisateurCourant}=await import("@/lib/supabase/server");
  const user=await utilisateurCourant();
  const {data,error}=await createAdminClient().rpc("lister_fiches_clubs",{
    p_recherche:q.slice(0,60),p_page:page,p_surface:filtres.surface || null,
    p_rayon:filtres.rayon ?? null,p_tri:filtres.tri ?? "nom",p_visiteur:user?.id ?? null,
  });
  if(error) throw new Error(error.code==="P0001" ? error.message : "L’annuaire des clubs est momentanément indisponible.");
  return data as {clubs:FicheClubPublique[];total:number};
}
export async function distanceClubsDisponible() {
  const {utilisateurCourant}=await import("@/lib/supabase/server");
  const user=await utilisateurCourant();
  if(!user)return false;
  const {data}=await createAdminClient().from("users").select("latitude,longitude,is_deleted,is_blocked").eq("id",user.id).maybeSingle();
  return !!data && !data.is_deleted && !data.is_blocked && data.latitude!=null && data.longitude!=null;
}
export async function lireFicheClub(id: string): Promise<FicheClubPublique | null> {
  if (!UUID_CLUB.test(id)) return null;
  const { data, error } = await createAdminClient().from("clubs").select(COLONNES).eq("id", id).eq("archived", false).maybeSingle();
  if (error) throw new Error("La fiche club est momentanément indisponible.");
  return data as FicheClubPublique | null;
}
export async function auteurFicheClub(id: string | null, revision: number) {
  if (!id) return revision ? "Administration Openranking" : "Catalogue Openranking";
  const { data, error } = await createAdminClient().from("users").select("prenom,nom,is_deleted").eq("id", id).maybeSingle();
  if (error) throw new Error("Auteur momentanément indisponible.");
  return !data || data.is_deleted ? "Joueur supprimé" : `${data.prenom ?? ""} ${data.nom ?? ""}`.trim() || "Joueur";
}

/** Les coordonnées du visiteur restent côté serveur ; seuls les km sont rendus. */
export async function indicateursClubs(clubs: {id:string;latitude?:number;longitude?:number}[]) {
  const {utilisateurCourant}=await import("@/lib/supabase/server");
  const {distanceKm}=await import("@/lib/geo");
  const user=await utilisateurCourant();
  const admin=createAdminClient();
  const {data:origine}=user ? await admin.from("users").select("latitude,longitude,is_deleted").eq("id",user.id).maybeSingle() : {data:null};
  const lignes=await Promise.all(clubs.map(async club=>{
    const {count,error}=await admin.from("users").select("id",{count:"exact",head:true}).eq("club_id",club.id).eq("is_deleted",false).eq("is_blocked",false);
    if(error) throw new Error("Les effectifs des clubs sont momentanément indisponibles.");
    const distance=origine && !origine.is_deleted && origine.latitude!=null && origine.longitude!=null && club.latitude!=null && club.longitude!=null
      ? distanceKm(origine.latitude,origine.longitude,club.latitude,club.longitude):null;
    return [club.id,{joueurs:count ?? 0,distance}] as const;
  }));
  return new Map(lignes);
}
