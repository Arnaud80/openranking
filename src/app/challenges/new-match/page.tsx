import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getActiveChallengeMatchesInfo } from "@/lib/challenges";
import { declarerMatchInvite, declarerMatchNonPlanifie } from "@/lib/matches";
import { nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { verifierCompatibiliteDefi } from "@/lib/matching-preferences";
import { LogMatchOpponentForm } from "@/components/log-match-opponent-form";
import { InviteMatchScoreForm } from "@/components/invite-match-score-form";
import { FORMAT_JEU_PAR_DEFAUT } from "@/lib/score";

async function declarerMatch(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const opponentId = String(formData.get("opponent_id"));
  try {
    await declarerMatchNonPlanifie(user.id, opponentId);
  } catch (error) {
    // Erreur métier attendue (ex. plafond de matchs en attente de résultat
    // atteint) : affichée sur la page plutôt que de laisser planter le rendu
    // du Server Action, même logique que /challenges/new.
    const libelle = error instanceof Error ? error.message : "Impossible d'enregistrer ce match.";
    redirect(`/challenges/new-match?erreur=${encodeURIComponent(libelle)}`);
  }
  redirect("/challenges");
}

async function envoyerInvitationMatch(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const score = String(formData.get("score") ?? "").trim();
  if (!score) return;
  const vainqueurId = formData.get("vainqueur_id");
  const abandonParId = formData.get("abandon_par_id");
  const dateJouee = formData.get("date_jouee");
  const message = formData.get("message");
  const formatJeu = formData.get("format_jeu");
  try {
    await declarerMatchInvite({
      auteurId: user.id,
      invitedEmail: String(formData.get("invite_email") ?? ""),
      score,
      vainqueurDeclare: vainqueurId ? String(vainqueurId) : null,
      abandonParId: abandonParId ? String(abandonParId) : null,
      dateJouee: dateJouee ? String(dateJouee) : null,
      message: message ? String(message) : null,
      formatJeu: formatJeu ? String(formatJeu) : FORMAT_JEU_PAR_DEFAUT,
    });
  } catch (error) {
    const libelle = error instanceof Error ? error.message : "Impossible d'envoyer l'invitation.";
    redirect(`/challenges/new-match?erreur=${encodeURIComponent(libelle)}`);
  }
  redirect("/challenges");
}

export const metadata = { robots: { index: false, follow: false } };

export default async function NewMatchPage({
  searchParams,
}: {
  searchParams: { erreur?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=%2Fchallenges%2Fnew-match");

  // Vérifié en amont pour ne pas afficher le formulaire quand le plafond de
  // matchs en attente de résultat est déjà atteint (cf.
  // getActiveChallengeMatchesInfo, qui compte désormais aussi les matchs
  // déclarés directement, pas seulement ceux nés d'un défi) —
  // declarerMatchNonPlanifie revérifie quand même la règle au moment de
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
  const joueurs = (joueursData ?? [])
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
      pseudo: profils.get(j.user_id)?.pseudo ?? "",
      elo: Number(j.elo_rating),
      classementFederal: profils.get(j.user_id)?.classement_federal ?? null,
      sexe: profils.get(j.user_id)?.sexe ?? null,
      avatarUrl: profils.get(j.user_id)?.avatar_url ?? null,
    }));

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">Déclarer un match déjà joué</h1>
        <Link href="/challenges" className="pill pill--outline pill--sm">
          ← Défis
        </Link>
      </div>
      <p className="page-intro">
        Vous avez joué sans passer par un défi Openranking ? Choisissez un adversaire déjà inscrit,
        ou invitez-le par email en saisissant le score tout de suite.
      </p>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <div className="card wizard-card">
        {limiteAtteinte ? (
          <p className="text-note">
            Vous avez déjà {mesMatchsActifs.max} matchs en attente de résultat. Terminez-en un (depuis
            la page Défis) avant d&apos;en déclarer un nouveau.
          </p>
        ) : (
          <>
            {joueurs.length === 0 ? (
              <p className="text-note">Aucun autre joueur inscrit disponible pour le moment.</p>
            ) : (
              <LogMatchOpponentForm joueurs={joueurs} declarerMatch={declarerMatch} />
            )}
            <div className="list-heading">Ou inviter quelqu&apos;un qui n&apos;est pas encore inscrit</div>
            <p className="text-note">
              L&apos;adversaire n&apos;a pas encore de cote Openranking. Le calcul ELO se fera à
              partir de sa cote de départ une fois inscrit (classement fédéral déclaré à
              l&apos;inscription, ou 1100 par défaut).
            </p>
            <InviteMatchScoreForm
              auteur={{
                id: user.id,
                nom: nomAffiche(profils.get(user.id)),
              }}
              envoyerInvitation={envoyerInvitationMatch}
            />
          </>
        )}
      </div>
    </div>
  );
}
