import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getActiveChallengeMatchesInfo } from "@/lib/challenges";
import { declarerMatchInvite, declarerMatchNonPlanifie, proposerScore } from "@/lib/matches";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { MESSAGE_PROFIL_INCOMPLET, raisonProfilIncomplet } from "@/lib/profil-complet";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { avecDistances } from "@/lib/distances";
import { LogMatchForm } from "@/components/log-match-form";
import { FORMAT_JEU_PAR_DEFAUT, type FormatJeu } from "@/lib/score";
import { estFormatJeu } from "@/lib/match-invite";

function messageErreur(error: unknown, repli: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return repli;
}

function lireSaisie(formData: FormData) {
  const formatBrut = String(formData.get("format_jeu") ?? "");
  if (formatBrut && !estFormatJeu(formatBrut)) {
    throw new Error("Format de jeu invalide.");
  }
  const formatJeu: FormatJeu = estFormatJeu(formatBrut) ? formatBrut : FORMAT_JEU_PAR_DEFAUT;
  const vainqueur = formData.get("vainqueur_id");
  const abandon = formData.get("abandon_par_id");
  const dateJouee = formData.get("date_jouee");
  const message = formData.get("message");
  return {
    score: String(formData.get("score") ?? "").trim(),
    vainqueurDeclare: vainqueur ? String(vainqueur) : null,
    abandonParId: abandon ? String(abandon) : null,
    dateJouee: dateJouee ? String(dateJouee) : null,
    message: message ? String(message) : null,
    formatJeu,
  };
}

async function enregistrerMatch(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  try {
    const saisie = lireSaisie(formData);
    if (!saisie.score) throw new Error("Le score est obligatoire.");

    const canal = String(formData.get("canal") ?? "");
    if (canal === "invite") {
      await declarerMatchInvite({
        auteurId: user.id,
        invitedEmail: String(formData.get("invite_email") ?? ""),
        ...saisie,
      });
    } else {
      const opponentId = String(formData.get("opponent_id") ?? "");
      const match = await declarerMatchNonPlanifie(user.id, opponentId);
      try {
        await proposerScore(
          match.id,
          user.id,
          saisie.score,
          saisie.vainqueurDeclare,
          saisie.abandonParId,
          saisie.dateJouee,
          saisie.message,
          saisie.formatJeu
        );
      } catch (scoreErr) {
        // L'insert a déjà eu lieu : sans cette annulation, un score refusé
        // laisserait un match nu qui bloque un nouveau défi avec la même
        // personne. On n'annule que si le score n'a pas été écrit.
        const { error: annulationError } = await supabase
          .from("matches")
          .update({ statut: "annule" })
          .eq("id", match.id)
          .eq("joueur1_id", user.id)
          .is("score_propose", null);
        if (annulationError) {
          console.error("[new-match] annulation du match sans score échouée :", annulationError);
        }
        throw scoreErr;
      }
    }
  } catch (error) {
    // Erreur métier attendue (plafond, score, email) : affichée sur la page
    // plutôt que de laisser planter le rendu du Server Action.
    const libelle = messageErreur(error, "Impossible d'enregistrer ce match.");
    redirect(`/challenges/new-match?erreur=${encodeURIComponent(libelle)}`);
  }
  redirect("/challenges");
}

export const metadata = { robots: { index: false, follow: false } };

export default async function NewMatchPage(props: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=%2Fchallenges%2Fnew-match");

  // Vérifié en amont pour ne pas afficher le formulaire quand le plafond de
  // matchs en attente de résultat est déjà atteint (cf.
  // getActiveChallengeMatchesInfo, qui compte désormais aussi les matchs
  // déclarés directement et les invitations de score, pas seulement ceux nés
  // d'un défi) — l'action revérifie quand même la règle au moment de
  // l'envoi, en garde-fou contre une soumission concurrente.
  const mesMatchsActifs = await getActiveChallengeMatchesInfo(user.id);
  const limiteAtteinte = mesMatchsActifs.count >= mesMatchsActifs.max;

  const { data: joueursData } = limiteAtteinte
    ? ({ data: [] } as { data: { user_id: string; elo_rating: number }[] })
    : await supabase
        .from("sport_profiles")
        .select("user_id, elo_rating")
        .eq("sport", "tennis")
        .neq("user_id", user.id)
        .order("elo_rating", { ascending: false })
        .limit(30);

  // Pas plus d'un match actif à la fois avec la même personne (cf.
  // declarerMatchNonPlanifie, qui bloque quand même l'envoi côté serveur) :
  // on retire ces adversaires-là de la liste plutôt que de laisser
  // l'utilisateur tomber sur l'erreur après coup — même filtre élargi
  // (tournament_id is null) que /challenges/new.
  const { data: matchsActifs } = limiteAtteinte
    ? { data: [] as { joueur1_id: string; joueur2_id: string }[] }
    : await supabase
        .from("matches")
        .select("joueur1_id, joueur2_id")
        .is("tournament_id", null)
        .in("statut", ["en_attente", "contre_proposition", "litige"])
        .or(`joueur1_id.eq.${user.id},joueur2_id.eq.${user.id}`);
  const adversairesDejaEngages = new Set(
    (matchsActifs ?? []).map((m) => (m.joueur1_id === user.id ? m.joueur2_id : m.joueur1_id))
  );

  const profils = await getPublicProfiles([...(joueursData ?? []).map((j) => j.user_id), user.id]);
  const moiCompat = { sexe: profils.get(user.id)?.sexe ?? null, preferenceMixite: profils.get(user.id)?.preference_mixite ?? "peu_importe" };
  const joueurs = await avecDistances((joueursData ?? [])
    .filter(
      (j) =>
        !adversairesDejaEngages.has(j.user_id) &&
        !profils.get(j.user_id)?.is_deleted &&
        verifierCompatibiliteDefi(moiCompat, {
          sexe: profils.get(j.user_id)?.sexe ?? null,
          preferenceMixite: profils.get(j.user_id)?.preference_mixite ?? "peu_importe",
        }) === null
    )
    .map((j: any) => ({
      userId: j.user_id,
      nom: nomAffiche(profils.get(j.user_id)),
      elo: Number(j.elo_rating),
      classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
      sexe: profils.get(j.user_id)?.sexe ?? null,
      avatarUrl: profils.get(j.user_id)?.avatar_url ?? null,
    })));

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Déclarer un match déjà joué</h1>
        <Link href="/challenges" className="pill pill--outline pill--sm">
          ← Défis
        </Link>
      </div>
      <p className="page-intro">
        Vous avez joué sans passer par un défi ? Indiquez l&apos;adversaire et le résultat : il
        pourra valider le score.
      </p>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <div className="card wizard-card">
        {raisonProfilIncomplet(profils.get(user.id)) ? (
          <p className="text-note">
            {MESSAGE_PROFIL_INCOMPLET}{" "}
            <Link href="/profile?next=%2Fchallenges%2Fnew-match">Compléter mon profil</Link>
          </p>
        ) : limiteAtteinte ? (
          <p className="text-note">
            Vous avez déjà {mesMatchsActifs.max} matchs en attente de résultat. Terminez-en un (depuis
            la page Défis) avant d&apos;en déclarer un nouveau.
          </p>
        ) : (
          <LogMatchForm
            joueurs={joueurs}
            auteur={{ id: user.id, nom: nomAffiche(profils.get(user.id)) }}
            enregistrerMatch={enregistrerMatch}
          />
        )}
      </div>
    </div>
  );
}
