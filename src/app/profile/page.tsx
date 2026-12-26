import { chercherVillesLieu } from "@/lib/communes-geo";
import { NotificationPreferences } from "@/components/notification-preferences";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ChangePasswordForm } from "@/components/change-password-form";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { IdentityCard } from "@/components/identity-card";
import { CoordonneesAutosave } from "@/components/coordonnees-autosave";
import { LicenseCard } from "@/components/license-card";
import { GenrePreferencesCard } from "@/components/genre-preferences-card";
import { LieuJeuCard, type LieuAffiche } from "@/components/lieu-jeu-card";
import { TerminerInscription, type SaisieInscription } from "@/components/terminer-inscription";
import { AvatarUploadCard } from "@/components/avatar-upload-card";
import { InstallerApplication } from "@/components/installer-application";
import { Avatar } from "@/components/avatar";
import { PlayerHoverCard } from "@/components/player-hover-card";
import type { SaveResult } from "@/components/profile-status";
import { deleteAccount } from "@/lib/account";
import { rechercherClubs, chargerClub } from "@/lib/clubs";
import type { SaisieLieu } from "@/lib/geocodage";
import { ecrireLieuDuJoueur, verifierSaisieLieu } from "@/lib/lieu-joueur";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";
import { getPlayerRecentMatches } from "@/lib/player-profile";
import { getPublicProfiles } from "@/lib/public-profiles";
import { libelleFormatJeu } from "@/lib/score";
import {
  normaliserNomPersonne,
  normaliserPseudoFacebook,
  nomAffiche,
  formatElo,
  formatDate,
  resultatBadge,
  optionsClassementFederal,
} from "@/lib/format";
import { raisonProfilIncomplet } from "@/lib/profil-complet";
import { envoyerInvitationCommunauteSiDue, lienCommunauteConfigure } from "@/lib/whatsapp-communaute";
import { cheminInterneSur } from "@/lib/safe-redirect";
import { validatePassword } from "@/lib/password";

async function modifierNotifications(canal: "email" | "push", active: boolean): Promise<SaveResult> {
  "use server";
  if ((canal !== "email" && canal !== "push") || typeof active !== "boolean") return { ok: false, erreur: "Préférence invalide." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n’êtes plus connecté(e)." };
  const { error } = await supabase.from("users").update({ [canal === "email" ? "notifications_email" : "notifications_push"]: active }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d’enregistrer les préférences." };
  revalidatePath("/profile");
  return { ok: true };
}

async function modifierCommunauteWhatsApp(active: boolean): Promise<SaveResult> {
  "use server";
  if (typeof active !== "boolean") return { ok: false, erreur: "Préférence invalide." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n’êtes plus connecté(e)." };
  const { error } = await supabase.from("users").update({ optin_whatsapp_communaute: active }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d’enregistrer la préférence." };
  // Invitation par email si le joueur vient de consentir (fail-soft, issue #285).
  if (active) await envoyerInvitationCommunauteSiDue(user.id);
  revalidatePath("/profile");
  return { ok: true };
}

async function modifierPrenom(prenom: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const net = normaliserNomPersonne(prenom, "prénom");
  if (!net.ok) return { ok: false, erreur: net.erreur };

  const { error } = await supabase.from("users").update({ prenom: net.valeur }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le prénom." };
  revalidatePath("/profile");
  revalidatePath("/");
  return { ok: true };
}

async function modifierNom(nom: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const net = normaliserNomPersonne(nom, "nom");
  if (!net.ok) return { ok: false, erreur: net.erreur };

  const { error } = await supabase.from("users").update({ nom: net.valeur }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le nom." };
  revalidatePath("/profile");
  revalidatePath("/");
  return { ok: true };
}

async function modifierCoordonnees(input: {
  telephone: string;
  whatsappMemeNumero: boolean;
  facebook: string;
  contactPrefere: string;
}): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const telephone = input.telephone.trim() || null;
  // WhatsApp n'est plus un champ libre : la quasi-totalité des numéros
  // WhatsApp personnels sont le même numéro que le téléphone, donc on ne le
  // redemande pas séparément — une case à cocher suffit (cf. LinkedIn,
  // fiches Google Business...). whatsapp reste dérivé de telephone, jamais
  // une valeur distincte saisie par l'utilisateur.
  const whatsapp = input.whatsappMemeNumero ? telephone : null;
  const facebook = normaliserPseudoFacebook(input.facebook);
  let contactPrefere = input.contactPrefere.trim() || null;

  // Garde-fou de cohérence : le moyen préféré doit pointer vers un champ
  // effectivement renseigné (l'email de contact = l'email de connexion,
  // toujours renseigné).
  const valeurs: Record<string, string | null> = { email: user.email ?? null, telephone, whatsapp, facebook };
  if (contactPrefere && !valeurs[contactPrefere]) {
    // Champ correspondant vide (ex. "WhatsApp" choisi sans cocher "même
    // numéro", ou "Facebook" choisi sans pseudo renseigné) : on enregistre
    // quand même téléphone/whatsapp/facebook mais on refuse de faire
    // disparaître silencieusement le choix de préférence — l'utilisateur
    // doit savoir pourquoi elle n'a pas été prise en compte plutôt que de
    // la voir simplement revenir à "aucune" sans explication.
    await supabase.from("users").update({ telephone, whatsapp, facebook }).eq("id", user.id);
    const libelles: Record<string, string> = {
      telephone: "Téléphone",
      whatsapp: "WhatsApp (cochez \"Ce numéro est aussi disponible sur WhatsApp\")",
      facebook: "Facebook",
    };
    return {
      ok: false,
      erreur: `Moyen de contact préféré non enregistré : le champ "${libelles[contactPrefere] ?? contactPrefere}" est vide.`,
    };
  }

  const { error } = await supabase
    .from("users")
    .update({ telephone, whatsapp, facebook, contact_prefere: contactPrefere })
    .eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer les coordonnées." };
  return { ok: true };
}

async function appliquerClassementFederal(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  classementFederal: string
): Promise<SaveResult> {
  const valeur = classementFederal.trim() || null;

  const { error } = await supabase.from("users").update({ classement_federal: valeur }).eq("id", userId);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le classement fédéral." };

  const { data: mapping } = valeur
    ? await supabase.from("federal_ranking_elo_mapping").select("elo_initial").eq("classement_federal", valeur).maybeSingle()
    : { data: null };

  const eloInitial = mapping?.elo_initial ?? ELO_INITIAL_PAR_DEFAUT;

  const { data: profil } = await supabase
    .from("sport_profiles")
    .select("id, nb_matchs_joues")
    .eq("user_id", userId)
    .eq("sport", "tennis")
    .maybeSingle();

  if (!profil) {
    // Devrait être rare : handle_new_user crée ce profil dès l'inscription.
    // Filet de sécurité pour les comptes créés avant cette automatisation.
    await supabase.from("sport_profiles").insert({ user_id: userId, sport: "tennis", elo_rating: eloInitial });
  } else if (profil.nb_matchs_joues === 0) {
    // Le classement fédéral ne réajuste l'ELO que tant qu'aucun match n'a
    // encore été joué — au-delà, l'ELO reflète des résultats réels, pas
    // seulement une déclaration qu'on pourrait changer après coup.
    await supabase.from("sport_profiles").update({ elo_rating: eloInitial }).eq("id", profil.id);
  }

  return { ok: true };
}

async function modifierClassementFederal(classementFederal: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };
  return appliquerClassementFederal(supabase, user.id, classementFederal);
}

async function modifierNumeroLicence(numeroLicence: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const { error } = await supabase
    .from("users")
    .update({ numero_licence: numeroLicence.trim() || null })
    .eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le numéro de licence." };
  return { ok: true };
}

/** Enregistre la photo uploadée depuis /profile (AvatarUploadCard) — le
 * fichier est déjà recadré/redimensionné et téléversé côté navigateur avant
 * cet appel (le client a la session pour écrire dans son propre dossier du
 * bucket "avatars", cf. les policies storage.objects dans schema.sql) ; on
 * ne fait ici que persister l'URL publique. Vérifie que l'URL pointe bien
 * vers le dossier de l'utilisateur courant dans ce bucket, en garde-fou
 * contre une requête manipulée qui tenterait d'enregistrer une URL externe
 * arbitraire comme si elle venait d'un upload. */
async function enregistrerPhoto(url: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  // Validation d'origine stricte (faille M3) : `url.includes()` ne contrôlait
  // que la sous-chaîne du chemin, pas l'hôte — `https://attaquant.tld/avatars/
  // <mon-uid>/x.jpg` passait et était rendu (en <img> brut) à tous les
  // visiteurs (pixel traçant/contenu arbitraire). On exige désormais l'origine
  // exacte du projet Supabase + le chemin du bucket propre à l'utilisateur.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let urlValide = false;
  try {
    const u = new URL(url);
    const origineAttendue = new URL(supabaseUrl).origin;
    urlValide =
      u.origin === origineAttendue &&
      u.pathname.startsWith(`/storage/v1/object/public/avatars/${user.id}/`);
  } catch {
    urlValide = false;
  }
  if (!urlValide) {
    return { ok: false, erreur: "Photo invalide." };
  }

  const { error } = await supabase
    .from("users")
    .update({ avatar_url: url, avatar_source: "upload" })
    .eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer la photo." };
  return { ok: true };
}

/** Reprend la photo d'un tiers OAuth déjà lié au compte — relit
 * `user.identities` côté serveur (jamais une URL fournie par le client) pour
 * ne jamais faire confiance à une valeur qui n'aurait pas été vérifiée. */
async function synchroniserPhotoDepuisTiers(provider: string): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const identite = user.identities?.find((i) => i.provider === provider);
  const avatarUrl = (identite?.identity_data?.avatar_url ?? identite?.identity_data?.picture) as string | undefined;
  if (!avatarUrl) {
    return { ok: false, erreur: "Aucune photo disponible pour ce compte." };
  }

  const { error } = await supabase
    .from("users")
    .update({ avatar_url: avatarUrl, avatar_source: provider })
    .eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible de mettre à jour la photo." };
  return { ok: true };
}

async function modifierSexe(sexe: "F" | "M"): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const { error } = await supabase.from("users").update({ sexe }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer le genre." };
  return { ok: true };
}

async function modifierPreferenceMixite(preferenceMixite: "peu_importe" | "non_mixte"): Promise<SaveResult> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const { error } = await supabase.from("users").update({ preference_mixite: preferenceMixite }).eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer la préférence." };
  return { ok: true };
}

async function enregistrerLieu(saisie: SaisieLieu): Promise<
  { ok: true; lieu: LieuAffiche | null } | { ok: false; erreur: string; communes?: { code: string; nom: string }[] }
> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };
  return ecrireLieuDuJoueur(user.id, saisie);
}

async function preparerLieuCompletion(saisie: SaisieLieu) {
  "use server";
  return verifierSaisieLieu(saisie);
}

async function terminerInscription(saisie: SaisieInscription): Promise<
  { ok: true } | { ok: false; erreur: string; communes?: { code: string; nom: string }[] }
> {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  const { data: actuel } = await supabase.from("users").select("is_deleted").eq("id", user.id).maybeSingle();
  if (actuel?.is_deleted) return { ok: false, erreur: "Ce compte est supprimé." };

  const prenom = normaliserNomPersonne(saisie.prenom, "prénom");
  const nom = normaliserNomPersonne(saisie.nom, "nom");
  if (!prenom.ok) return { ok: false, erreur: prenom.erreur };
  if (!nom.ok) return { ok: false, erreur: nom.erreur };
  if (saisie.sexe !== "F" && saisie.sexe !== "M") {
    return { ok: false, erreur: "Le genre est obligatoire." };
  }
  if (saisie.preferenceMixite !== "peu_importe" && saisie.preferenceMixite !== "non_mixte") {
    return { ok: false, erreur: "Préférence de rencontre invalide." };
  }
  if (!saisie.lieu || saisie.lieu.ancre === null) {
    return { ok: false, erreur: "Indiquez votre club ou votre ville." };
  }

  const lieu = await ecrireLieuDuJoueur(user.id, saisie.lieu);
  if (!lieu.ok) return lieu;

  const { error } = await supabase
    .from("users")
    .update({
      prenom: prenom.valeur,
      nom: nom.valeur,
      sexe: saisie.sexe,
      preference_mixite: saisie.preferenceMixite,
    })
    .eq("id", user.id);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer l'inscription." };

  const classement = await appliquerClassementFederal(supabase, user.id, saisie.classementFederal);
  if (!classement.ok) return classement;

  revalidatePath("/profile");
  revalidatePath("/");
  redirect(cheminInterneSur(saisie.suite));
}

async function rechercherVillesProfil(texte: string) {
  "use server";
  return chercherVillesLieu(texte);
}

async function rechercherClubsProfil(texte: string) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, erreur: "Vous n'êtes plus connecté(e)." };
  return rechercherClubs(texte);
}

async function supprimerMonCompte() {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  try {
    await deleteAccount(user.id);
  } catch (error) {
    // Erreur métier attendue (ex. tournoi non terminé) : affichée sur la
    // page plutôt que de laisser planter le rendu du Server Action, même
    // pattern que envoyerDefi (src/app/challenges/new/page.tsx).
    const message = error instanceof Error ? error.message : "Impossible de supprimer le compte.";
    redirect(`/profile?erreur=${encodeURIComponent(message)}`);
  }

  await supabase.auth.signOut();
  redirect("/compte-supprime");
}

async function changerMotDePasse(
  motDePasseActuel: string,
  nouveauMotDePasse: string
): Promise<SaveResult> {
  "use server";
  if (typeof motDePasseActuel !== "string" || typeof nouveauMotDePasse !== "string") {
    return { ok: false, erreur: "Mot de passe invalide." };
  }
  const validation = validatePassword(nouveauMotDePasse);
  if (!validation.valid) return { ok: false, erreur: validation.errors.join(" ") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };

  // L'identité email est lue depuis la session serveur, jamais déduite d'une
  // prop ou d'un champ du navigateur. Pour ce type de compte, le mot de passe
  // actuel est revérifié auprès de GoTrue avant toute modification.
  const aIdentiteEmail = (user.identities ?? []).some((identite) => identite.provider === "email");
  if (aIdentiteEmail) {
    if (!motDePasseActuel || !user.email) {
      return { ok: false, erreur: "Saisissez votre mot de passe actuel." };
    }
    const { error: erreurVerification } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: motDePasseActuel,
    });
    if (erreurVerification) {
      return { ok: false, erreur: "Le mot de passe actuel est incorrect." };
    }
  } else {
    // Ajout d'un premier mot de passe sur un compte OAuth uniquement : on
    // exige une véritable connexion récente (24 h), pas un simple cookie de
    // session ancien encore valide.
    const derniereConnexion = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : Number.NaN;
    if (!Number.isFinite(derniereConnexion) || Date.now() - derniereConnexion > 24 * 3_600_000) {
      return {
        ok: false,
        erreur: "Par sécurité, reconnectez-vous avec Google/Facebook/X puis réessayez : une connexion de moins de 24 h est requise pour ajouter un mot de passe.",
      };
    }
  }

  const { error } = await supabase.auth.updateUser({ password: nouveauMotDePasse });
  if (error) return { ok: false, erreur: `Erreur : ${error.message}` };
  return { ok: true };
}

export const metadata = { robots: { index: false, follow: false } };

export default async function ProfilePage(props: {
  searchParams: Promise<{ erreur?: string; next?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=%2Fprofile");

  const { data: profil } = await supabase.from("users").select("*").eq("id", user.id).single();
  const incomplet = raisonProfilIncomplet(profil);
  const suite = searchParams.next ? cheminInterneSur(searchParams.next) : null;

  if (incomplet && !profil?.is_deleted) {
    const bareme = await getBaremeClassementFederal();
    return (
      <div className="page">
        <div className="auth-page">
          <h1 className="page-title auth-title">Terminer l&apos;inscription</h1>
          <p className="auth-lead">
            Ces informations sont les mêmes que pour une inscription par email. Elles sont
            nécessaires pour défier, déclarer un match ou rejoindre un tournoi.
          </p>
          {searchParams.erreur && <p className="field-error" role="alert">{searchParams.erreur}</p>}
          <TerminerInscription
            prenomInitial={profil?.prenom ?? ""}
            nomInitial={profil?.nom ?? ""}
            sexeInitial={profil?.sexe === "F" || profil?.sexe === "M" ? profil.sexe : ""}
            preferenceMixiteInitial={
              profil?.preference_mixite === "non_mixte" ? "non_mixte" : "peu_importe"
            }
            classementInitial={profil?.classement_federal ?? ""}
            classementOptions={optionsClassementFederal(bareme)}
            suite={suite && suite !== "/profile" ? suite : null}
            rechercher={rechercherClubsProfil}
            rechercherVilles={rechercherVillesProfil}
            resoudre={preparerLieuCompletion}
            terminer={terminerInscription}
          />
          <p className="text-note">
            Photo, téléphone et licence se renseignent ensuite, depuis Mon profil.
          </p>
        </div>
      </div>
    );
  }

  // Issue #295 : recharge le code commune du club enregistré pour pré-remplir
  // le formulaire d'édition (réouverture « Modifier » de la carte Lieu de jeu).
  const clubSauvegarde =
    profil?.ancre_geo === "club" && profil.club_id ? await chargerClub(profil.club_id) : null;

  const { data: sportProfile } = await supabase
    .from("sport_profiles")
    .select("*")
    .eq("user_id", user.id)
    .eq("sport", "tennis")
    .single();

  const { data: trophees } = await supabase
    .from("user_trophies")
    .select("obtenu_le, trophies(categorie, seuil, libelle)")
    .eq("user_id", user.id)
    .order("obtenu_le", { ascending: false });

  const derniersMatchs = await getPlayerRecentMatches(user.id, 5);
  const adversaires = await getPublicProfiles(derniersMatchs.map((m) => m.adversaireId));
  const baremeClassementFederal = await getBaremeClassementFederal();

  // Lien de la communauté WhatsApp : lu uniquement pour un joueur ayant
  // consenti, et transmis à la carte Notifications (issue #285).
  const lienCommunaute = profil?.optin_whatsapp_communaute ? await lienCommunauteConfigure() : null;
  const nomComplet = nomAffiche(profil);

  // Tiers OAuth liés au compte qui exposent une photo différente de celle
  // actuellement utilisée — proposés comme source alternative dans
  // AvatarUploadCard ("Utiliser ma photo Google/Facebook/X").
  const LIBELLES_PROVIDER: Record<string, string> = {
    google: "Google",
    facebook: "Facebook",
    twitter: "X",
    x: "X",
  };
  const identitesAvecPhoto = (user.identities ?? [])
    .map((i) => ({
      provider: i.provider,
      avatarUrl: (i.identity_data?.avatar_url ?? i.identity_data?.picture) as string | undefined,
    }))
    .filter((i) => i.avatarUrl && i.avatarUrl !== profil?.avatar_url && LIBELLES_PROVIDER[i.provider])
    .map((i) => ({ provider: i.provider, libelle: LIBELLES_PROVIDER[i.provider] }));

  return (
    <div className="page page--wide">
      <div className="page-head">
        <h1 className="page-title">Mon profil</h1>
      </div>

      {searchParams.erreur && (
        <div className="card page-notice" role="alert">
          <p className="field-error">{searchParams.erreur}</p>
        </div>
      )}

      {suite && suite !== "/profile" && (
        <div className="card page-notice">
          <Link href={suite} className="pill pill--primary pill--sm">
            Continuer
          </Link>
        </div>
      )}

      <div className="main-grid">
        <div className="stack-col profile-cards">
          <div className="card">
            <AvatarUploadCard
              userId={user.id}
              nom={nomComplet}
              avatarUrlInitial={profil?.avatar_url ?? null}
              identitesAvecPhoto={identitesAvecPhoto}
              enregistrerPhoto={enregistrerPhoto}
              synchroniserPhotoDepuisTiers={synchroniserPhotoDepuisTiers}
            />
          </div>

          <div className="card">
            <IdentityCard
              prenomInitial={profil?.prenom ?? ""}
              nomInitial={profil?.nom ?? ""}
              savePrenom={modifierPrenom}
              saveNom={modifierNom}
            />
          </div>

          <div className="card">
            <LieuJeuCard
              initial={
                (profil?.ancre_geo === "club" || profil?.ancre_geo === "domicile") &&
                profil.commune
                  ? {
                      ancre: profil.ancre_geo,
                      club: profil.club ?? null,
                      clubId: profil.club_id ?? null,
                      codePostal: profil.code_postal,
                      codeCommune: clubSauvegarde?.codeCommune ?? null,
                      commune: profil.commune,
                    }
                  : null
              }
              resoudre={preparerLieuCompletion}
              enregistrer={enregistrerLieu}
              rechercher={rechercherClubsProfil}
              rechercherVilles={rechercherVillesProfil}
            />
          </div>

          <div className="card">
            <GenrePreferencesCard
              sexeInitial={(profil?.sexe as "F" | "M" | null) ?? ""}
              preferenceMixiteInitial={(profil?.preference_mixite as "peu_importe" | "non_mixte") ?? "peu_importe"}
              saveSexe={modifierSexe}
              savePreferenceMixite={modifierPreferenceMixite}
            />
          </div>

          <div className="card">
            <CoordonneesAutosave
              email={user.email ?? ""}
              telephoneInitial={profil?.telephone ?? ""}
              whatsappInitial={!!profil?.whatsapp}
              facebookInitial={profil?.facebook ?? ""}
              contactPrefereInitial={profil?.contact_prefere ?? ""}
              save={modifierCoordonnees}
            />
          </div>

          <div className="card">
            <h2 className="section-title card-section-title">
              Mot de passe
            </h2>
            <p className="text-note card-intro">
              Définissez ou changez le mot de passe de votre compte — utile aussi si vous vous êtes
              inscrit(e) via Google/Facebook/X et souhaitez pouvoir vous connecter avec un mot de
              passe.
            </p>
            <ChangePasswordForm
              motDePasseActuelRequis={(user.identities ?? []).some((identite) => identite.provider === "email")}
              save={changerMotDePasse}
            />
          </div>

          <div className="card">
            <LicenseCard
              classementInitial={profil?.classement_federal ?? ""}
              classementOptions={optionsClassementFederal(baremeClassementFederal)}
              numeroLicenceInitial={profil?.numero_licence ?? ""}
              saveClassement={modifierClassementFederal}
              saveNumeroLicence={modifierNumeroLicence}
            />
          </div>
        </div>

        <div className="side-col side-col--sticky">
          <div className="card card--primary">
            <div className="profile-identity">
              <Avatar url={profil?.avatar_url} nom={nomComplet} size={56} accent />
              <div>
                <div className="profile-name">{nomComplet}</div>
              </div>
            </div>
            <div
              className="eyebrow profile-rating-label"
            >
              ELO Tennis
            </div>
            <div className="profile-rating">
              {sportProfile ? formatElo(sportProfile.elo_rating) : "non initialisé"}
            </div>
            {profil?.classement_federal && (
              <div className="profile-federal">
                Classement fédéral : <strong>{profil.classement_federal}</strong>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head-row card-section-head">
              <h2 className="section-title section-title--sm">Mes derniers matchs</h2>
              <Link
                href={`/players/${user.id}`}
                className="section-link"
              >
                Historique complet →
              </Link>
            </div>
            {derniersMatchs.length === 0 ? (
              <p className="text-note">Aucun match pour le moment.</p>
            ) : (
              <div className="section-gap">
                {derniersMatchs.map((m) => (
                  <div key={m.id} className="card recent-match-card">
                    <div className="card-head-row">
                      <div className="sent-name">
                        vs <PlayerHoverCard userId={m.adversaireId}>{nomAffiche(adversaires.get(m.adversaireId))}</PlayerHoverCard>
                      </div>
                      {m.enAttenteValidation ? (
                        <span
                          className="badge badge--gray"
                          title="Score proposé, en attente de validation par l'adversaire — pas encore comptabilisé au classement ELO"
                        >
                          ⏳ En attente
                        </span>
                      ) : (
                        <span
                          className={`badge ${m.victoire ? "badge--accent" : "badge--gray"}`}
                          title={`${m.victoire ? "Victoire" : "Défaite"}${m.abandon ? " par abandon" : ""}`}
                        >
                          {resultatBadge(m.victoire, m.abandon)}
                        </span>
                      )}
                    </div>
                    <div className="sent-meta">
                      <span className="score-nowrap">{m.score}</span> · {formatDate(m.dateJouee ?? m.updatedAt)} ·{" "}
                      {libelleFormatJeu(m.formatJeu)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2 className="section-title section-title--sm card-section-head">
              Trophées
            </h2>
            {trophees && trophees.length > 0 ? (
              <ul className="trophy-list">
                {trophees.map((t: any, index: number) => (
                  <li key={index}>
                    🏆 {t.trophies?.libelle}
                    <span className="trophy-date">
                      {" "}
                      — obtenu le {new Date(t.obtenu_le).toLocaleDateString("fr-FR")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-note">
                Aucun trophée débloqué pour l&apos;instant. Relevez des défis, gagnez des matchs ou
                créez un tournoi !
              </p>
            )}
          </div>

          <div className="card">
            <h2 className="section-title section-title--sm card-section-title">
              Notifications
            </h2>
            <NotificationPreferences email={profil?.notifications_email ?? true} push={profil?.notifications_push ?? true} save={modifierNotifications} communauteWhatsApp={profil?.optin_whatsapp_communaute ?? false} lienCommunaute={lienCommunaute} saveCommunauteWhatsApp={modifierCommunauteWhatsApp} />
            <InstallerApplication
              variante="profil"
              clePublique={process.env.VAPID_PUBLIC_KEY ?? ""}
              connecte
            />
          </div>

          <div className="card card--danger">
            <h2 className="section-title section-title--sm card-section-title text-danger">
              Zone dangereuse
            </h2>
            <p className="text-note card-intro">
              Supprime définitivement votre compte et vos informations personnelles.
            </p>
            <DeleteAccountButton action={supprimerMonCompte} />
          </div>
        </div>
      </div>
    </div>
  );
}
