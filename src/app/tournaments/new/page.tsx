import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { awardTrophies } from "@/lib/trophies";
import { createTournament, inviteByEmail, inviteExistingPlayer } from "@/lib/tournaments";
import { getPublicProfiles } from "@/lib/public-profiles";
import { nomAffiche } from "@/lib/format";
import { avecDistances } from "@/lib/distances";
import { FORMAT_JEU_PAR_DEFAUT, type FormatJeu } from "@/lib/score";
import { TournamentWizard } from "@/components/tournament-wizard";
import { rechercherClubs } from "@/lib/clubs";
import { ecrireLieuTournoi, resoudreSaisieLieuTournoi } from "@/lib/lieu-tournoi-resolution";
import { lireSaisieLieuTournoi } from "@/lib/lieu-tournoi";
import { createAdminClient } from "@/lib/supabase/admin";

async function creerTournoi(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const nom = String(formData.get("nom"));
  const type = String(formData.get("type") || "prive") as "prive" | "ouvert";
  const nombreInvitations =
    formData.getAll("invite_user_id").filter(Boolean).length +
    formData.getAll("invite_email").filter(Boolean).length;
  if (nombreInvitations > 50) {
    redirect(`/tournaments/new?erreur=${encodeURIComponent("50 invitations maximum par création de tournoi.")}`);
  }
  const dateDebut = String(formData.get("date_debut") || "") || null;
  const dateFin = String(formData.get("date_fin") || "") || null;
  const dateLimiteInscription = String(formData.get("date_limite_inscription") || "") || null;
  const maxParticipants = Number(formData.get("max_participants") || 0) || null;
  const format = String(formData.get("format") || "poule") as "poule" | "elimination_directe";
  const poolSize = Number(formData.get("pool_size") || 4) || null;
  const mixite = String(formData.get("mixite") || "mixte") as "mixte" | "masculin" | "feminin";
  const formatJeu = (String(formData.get("format_jeu") || FORMAT_JEU_PAR_DEFAUT) as FormatJeu);
  const phaseFinale = formData.get("phase_finale") === "1";
  const lienInvitation = String(formData.get("lien_invitation") || "") || undefined;
  const lu = lireSaisieLieuTournoi({
    ancre: String(formData.get("lieu_ancre") ?? ""),
    clubId: String(formData.get("lieu_club_id") ?? ""),
    nom: String(formData.get("lieu_nom") ?? ""),
    codePostal: String(formData.get("lieu_code_postal") ?? ""),
    codeCommune: String(formData.get("lieu_code_commune") ?? ""),
  });
  if (!lu.ok) redirect(`/tournaments/new?erreur=${encodeURIComponent(lu.erreur)}`);
  const resolu = await resoudreSaisieLieuTournoi(lu.saisie);
  if (!resolu.ok) redirect(`/tournaments/new?erreur=${encodeURIComponent(resolu.erreur)}`);

  const tournoi = await createTournament({
    organisateurId: user.id,
    nom,
    type,
    format,
    poolSize: format === "poule" ? poolSize : null,
    mixite,
    formatJeu,
    phaseFinale,
    dateDebut,
    dateFin,
    dateLimiteInscription,
    maxParticipants,
    lienInvitation,
  });

  const lieuPose = await ecrireLieuTournoi(tournoi.id, user.id, resolu.pret);
  if (!lieuPose.ok) {
    const admin = createAdminClient();
    await admin.rpc("delete_tournament", { p_tournament_id: tournoi.id });
    redirect(`/tournaments/new?erreur=${encodeURIComponent(lieuPose.erreur)}`);
  }

  // Le tournoi est déjà créé à ce stade — une invitation individuelle qui
  // échoue (email invalide/déjà utilisé, joueur déjà invité...) ne doit pas
  // faire échouer toute l'action et laisser l'organisateur sur une page
  // blanche : on capture les échecs et on les remonte via l'URL plutôt que
  // de laisser une erreur non gérée interrompre la redirection.
  const echecsInvitations: string[] = [];
  if (type === "prive") {
    const inviteUserIds = formData.getAll("invite_user_id").map(String).filter(Boolean);
    const inviteEmails = formData.getAll("invite_email").map(String).filter(Boolean);

    for (const userId of inviteUserIds) {
      try {
        await inviteExistingPlayer(tournoi.id, userId);
      } catch {
        echecsInvitations.push(userId);
      }
    }
    for (const email of inviteEmails) {
      try {
        await inviteByEmail(tournoi.id, user.id, email, `/tournaments/${tournoi.id}`);
      } catch {
        echecsInvitations.push(email);
      }
    }
  }

  await awardTrophies(user.id);
  const params = new URLSearchParams({ created: "1" });
  if (echecsInvitations.length > 0) params.set("invite_echecs", echecsInvitations.join(","));
  redirect(`/tournaments/${tournoi.id}?${params.toString()}`);
}

async function rechercherClubsTournoi(texte: string) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, erreur: "Vous n'êtes plus connecté(e)." };
  return rechercherClubs(texte);
}

async function verifierLieuTournoi(saisie: {
  ancre: "club" | "commune";
  nom: string;
  codePostal: string;
  codeCommune: string;
}) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, erreur: "Vous n'êtes plus connecté(e)." };
  const lu = lireSaisieLieuTournoi({
    ancre: saisie.ancre,
    clubId: "",
    nom: saisie.nom,
    codePostal: saisie.codePostal,
    codeCommune: saisie.codeCommune,
  });
  if (!lu.ok) return lu;
  const resolu = await resoudreSaisieLieuTournoi(lu.saisie);
  if (!resolu.ok) return resolu;
  if (!resolu.pret.codePostal) return { ok: false as const, erreur: "Sélectionnez un club dans la liste." };
  return {
    ok: true as const,
    lieu: {
      ancre: resolu.pret.ancre,
      nom: resolu.pret.club,
      commune: resolu.pret.commune,
      codePostal: resolu.pret.codePostal,
      codeCommune: resolu.pret.codeCommune ?? "",
    },
  };
}

export const metadata = { robots: { index: false, follow: false } };

export default async function NewTournamentPage(props: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=%2Ftournaments%2Fnew");

  const { data: joueursData } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating")
    .eq("sport", "tennis")
    .neq("user_id", user.id)
    .order("elo_rating", { ascending: false })
    .limit(50);

  const profils = await getPublicProfiles((joueursData ?? []).map((j) => j.user_id));
  const joueurs = await avecDistances((joueursData ?? [])
    .filter((j) => profils.has(j.user_id) && !profils.get(j.user_id)?.is_deleted)
    .map((j: any) => ({
      userId: j.user_id,
      nom: nomAffiche(profils.get(j.user_id)),
      elo: Number(j.elo_rating),
      classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
      sexe: profils.get(j.user_id)?.sexe ?? null,
      preferenceMixite: profils.get(j.user_id)?.preference_mixite ?? "peu_importe",
      avatarUrl: profils.get(j.user_id)?.avatar_url ?? null,
    })));

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Créer un tournoi</h1>
        <Link href="/" className="pill pill--outline pill--sm">
          ← Accueil
        </Link>
      </div>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 18 }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <TournamentWizard
        action={creerTournoi}
        joueurs={joueurs}
        rechercherClubs={rechercherClubsTournoi}
        verifierLieu={verifierLieuTournoi}
      />
    </div>
  );
}
