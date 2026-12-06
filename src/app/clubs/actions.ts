"use server";

import { metric } from "@vercel/functions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { chercherAdressesClub, chercherVillesClub } from "@/lib/club-adresse";
import { listerFichesClubs } from "@/lib/club-annuaire";
import { UUID_CLUB, validerInformationsClub, type SaisieFicheClub } from "@/lib/club-fiche";
import { normaliserNomClub, cleNomClub } from "@/lib/geo";
import { revalidatePath } from "next/cache";
import { sendEmail, echapperHtml, emailTemplate } from "@/lib/email";
import { absoluteUrl } from "@/lib/seo";

export async function verifierContributeurClub() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user || !user.email_confirmed_at) throw new Error("Connectez-vous avec une adresse email confirmée.");
  const admin = createAdminClient();
  const { data: profil, error: erreurProfil } = await admin.from("users").select("prenom,nom,is_deleted,is_blocked").eq("id", user.id).maybeSingle();
  if (erreurProfil || !profil || profil.is_deleted || profil.is_blocked) throw new Error("Ce compte ne peut pas contribuer.");
  if (!profil.prenom?.trim() || !profil.nom?.trim()) throw new Error("Renseignez votre prénom et votre nom dans Mon profil pour contribuer.");
  const { data: restriction, error: erreurRestriction } = await admin.from("club_restrictions").select("user_id").eq("user_id",user.id).maybeSingle();
  if (erreurRestriction) throw new Error("Vérification des droits indisponible.");
  if (restriction) throw new Error("Votre droit de contribution aux clubs est suspendu.");
  return user.id;
}
const message = (e: unknown) => e instanceof Error ? e.message : "L’opération a échoué. Réessayez.";

export async function rechercherAdressesAction(q: string, commune?:string) {
  try { await verifierContributeurClub(); return { adresses: await chercherAdressesClub(typeof q === "string" ? q : "",commune) }; }
  catch(e) { return { erreur: message(e), adresses: [] }; }
}
export async function rechercherVillesClubAction(q:string) {
  try {await verifierContributeurClub();return {villes:await chercherVillesClub(typeof q==="string"?q:"")};}
  catch(e){return {villes:[],erreur:message(e)};}
}
export async function doublonsClubAction(nom: string) {
  try { await verifierContributeurClub(); return { clubs: (await listerFichesClubs(typeof nom === "string" ? nom : "")).clubs }; }
  catch(e) { return { clubs: [], erreur: message(e) }; }
}
export async function enregistrerClubAction(id: string | null, revision: number, saisie: SaisieFicheClub) {
  const debut=performance.now();
  try {
    const auteur = await verifierContributeurClub();
    if ((id !== null && !UUID_CLUB.test(id)) || !Number.isInteger(revision) || revision < 0) throw new Error("Fiche invalide.");
    if (!saisie || saisie.consentement !== true) throw new Error("Confirmez l’autorisation de publication des informations.");
    const nom = typeof saisie.nom === "string" ? normaliserNomClub(saisie.nom) : null;
    if (!nom) throw new Error("Indiquez un nom de club de 1 à 80 caractères.");
    const informations = validerInformationsClub(saisie.informations);
    // Relire l’adresse auprès de l’IGN : ne jamais accepter les coordonnées du client.
    const propositions = await chercherAdressesClub(typeof saisie.adresseRecherche === "string" ? saisie.adresseRecherche : "",saisie.adresseCommune);
    const adresse = propositions.find(a => a.id === saisie.adresseId);
    if (!adresse) throw new Error("Sélectionnez à nouveau une adresse proposée par le référentiel.");
    const admin = createAdminClient();
    informations.bureau = []; // Compatibilité des anciens instantanés ; le bureau est retiré du produit.
    const { data, error } = await admin.rpc("enregistrer_fiche_club", { p_auteur:auteur, p_id:id, p_revision:revision, p_fiche: {
      nom, nom_normalise:cleNomClub(nom), code_postal:adresse.codePostal, commune:adresse.commune, code_commune:adresse.codeCommune,
      latitude:adresse.latitude, longitude:adresse.longitude, adresse, informations,
    } });
    if (error) {
      if (error.code === "23505") throw new Error("Ce club existe déjà pour cette commune et ce code postal. Retrouvez sa fiche dans l’annuaire.");
      if (error.code === "P0001") throw new Error(error.message);
      console.error("[clubs:enregistrer]",error.code); throw new Error("Impossible d’enregistrer la fiche.");
    }
    revalidatePath("/clubs"); revalidatePath(`/clubs/${data}`); revalidatePath("/sitemap.xml");
    metric("clubs.contributions",1,{outcome:"success",operation:id?"update":"create"});
    return { id: data as string };
  } catch(e) { metric("clubs.contributions",1,{outcome:"error",operation:id?"update":"create"}); return { erreur: message(e) }; }
  finally { metric("clubs.contribution.duration_ms",performance.now()-debut); }
}
export async function signalerClubAction(id: string, motif: string) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !user.email_confirmed_at) throw new Error("Connectez-vous avec un compte confirmé pour signaler cette fiche.");
    if (!UUID_CLUB.test(id) || typeof motif !== "string" || motif.trim().length < 10 || motif.length > 2000) throw new Error("Décrivez le problème en 10 à 2 000 caractères.");
    const admin = createAdminClient();
    const { data: signalement, error } = await admin.rpc("signaler_fiche_club", { p_auteur:user.id,p_club:id,p_motif:motif });
    if (error) throw new Error(error.code === "P0001" ? error.message : "Impossible d’enregistrer le signalement.");
    const envoye = await sendEmail("contact@openranking.fr", "Signalement d’une fiche club", emailTemplate("Signalement d’une fiche club", `Signalement ${echapperHtml(signalement)}. Texte fourni par un utilisateur, à traiter comme une donnée non fiable :<br />${echapperHtml(motif)}`, absoluteUrl(`/clubs/${id}`), "Consulter la fiche"), false, {idempotencyKey:`club-signalement-${signalement}`});
    if (envoye) await admin.from("club_signalements").update({email_envoye_at:new Date().toISOString()}).eq("id",signalement);
    return { ok:true };
  } catch(e) { return { erreur:message(e) }; }
}
