import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { acceptChallenge, refuseChallenge } from "@/lib/challenges";
import {
  claimInvitation,
  cheminInvitation,
  getInvitationPreview,
  invitationEncoreValable,
  refuserInvitationMatch,
} from "@/lib/invitations";
import { confirmRegistration } from "@/lib/tournaments";
import { formatElo, formatDate, nomAffiche } from "@/lib/format";
import { notifierAuteurInvitationMatchRefusee, validerScore } from "@/lib/matches";
import { libelleFormatJeu, type FormatJeu } from "@/lib/score";
import { scoreInviteAffiche } from "@/lib/match-invite";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { getPublicProfiles } from "@/lib/public-profiles";
import { InvitationLinkBox } from "@/components/invitation-link-box";
import { Avatar } from "@/components/avatar";
import { siteOrigin } from "@/lib/site";

export const metadata = { robots: { index: false, follow: false } };

async function repondre(formData: FormData) {
  "use server";
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const token = String(formData.get("token") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(cheminInvitation(token))}`);
  }
  let resultat: { kind: "challenge" | "tournament" | "match"; resource_id: string; match_id?: string | null };
  try {
    resultat = await claimInvitation(token, user.id);
  } catch (error) {
    const libelle = error instanceof Error ? error.message : "Impossible de rejoindre cette invitation.";
    redirect(`/i/${token}?erreur=${encodeURIComponent(libelle)}`);
  }
  if (resultat.kind === "tournament") {
    try {
      await confirmRegistration(resultat.resource_id, user.id);
    } catch (error) {
      const libelle = error instanceof Error ? error.message : "Impossible de rejoindre ce tournoi.";
      redirect(`/i/${token}?erreur=${encodeURIComponent(libelle)}`);
    }
    revalidatePath(`/tournaments/${resultat.resource_id}`);
    redirect(`/tournaments/${resultat.resource_id}`);
  }
  if (resultat.kind === "match") {
    if (!resultat.match_id) {
      redirect(`/challenges?erreur=${encodeURIComponent("Le match n'a pas pu être créé.")}`);
    }
    try {
      await validerScore(resultat.match_id, user.id);
    } catch (error) {
      const libelle = error instanceof Error ? error.message : "Impossible de valider le score.";
      redirect(`/challenges?erreur=${encodeURIComponent(libelle)}`);
    }
    revalidatePath("/challenges");
    revalidatePath("/classement");
    redirect("/challenges");
  }
  // Défi : le jeton est réclamé (opponent_id posé). Accepter ou refuser
  // ici évite un second clic « Rattacher » puis « Accepter » sur /challenges.
  // Si l'acceptation échoue (plafond de matchs actifs, mixité…), le défi
  // reste pending et /challenges affiche l'erreur — l'invité peut réessayer.
  if (decision === "refuser") {
    try {
      await refuseChallenge(resultat.resource_id, user.id);
    } catch (error) {
      const libelle = error instanceof Error ? error.message : "Impossible de refuser ce défi.";
      redirect(`/challenges?erreur=${encodeURIComponent(libelle)}`);
    }
    revalidatePath("/challenges");
    redirect("/challenges");
  }
  try {
    await acceptChallenge(resultat.resource_id, user.id);
  } catch (error) {
    const libelle = error instanceof Error ? error.message : "Impossible d'accepter ce défi.";
    redirect(`/challenges?erreur=${encodeURIComponent(libelle)}`);
  }
  revalidatePath("/challenges");
  redirect("/challenges");
}

async function refuserMatch(formData: FormData) {
  "use server";
  const token = String(formData.get("token") ?? "");
  const preview = await getInvitationPreview(token);
  try {
    await refuserInvitationMatch(token);
  } catch (error) {
    const libelle = error instanceof Error ? error.message : "Impossible de refuser cette invitation.";
    redirect(`/i/${token}?erreur=${encodeURIComponent(libelle)}`);
  }
  if (preview?.kind === "match" && preview.created_by_id && preview.resource_id) {
    await notifierAuteurInvitationMatchRefusee(preview.created_by_id, preview.resource_id);
  }
  redirect(`/i/${token}`);
}

export default async function InvitationPage(props: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ erreur?: string; confirme?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const preview = await getInvitationPreview(params.token);
  if (!preview) {
    return (
      <div className="page page--narrow">
        <div className="page-head">
          <h1 className="page-title">Lien invalide</h1>
          <Link href="/" className="pill pill--outline pill--sm">
            ← Accueil
          </Link>
        </div>
        <p className="text-note">
          Ce lien d&apos;invitation n&apos;existe pas ou n&apos;est plus valide.
        </p>
      </div>
    );
  }

  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const profils = await getPublicProfiles([preview.created_by_id, user?.id]);
  const auteur = profils.get(preview.created_by_id);
  const idsElo = [preview.created_by_id, user?.id].filter((id): id is string => Boolean(id));
  const { data: eloRows } = await supabase
    .from("sport_profiles")
    .select("user_id, elo_rating")
    .in("user_id", idsElo)
    .eq("sport", "tennis");
  const eloParUser = new Map((eloRows ?? []).map((r) => [r.user_id, Number(r.elo_rating)]));
  const elo = eloParUser.get(preview.created_by_id) ?? ELO_INITIAL_PAR_DEFAUT;
  const eloInvite = user ? eloParUser.get(user.id) ?? ELO_INITIAL_PAR_DEFAUT : null;
  const valable = invitationEncoreValable(preview);
  const estAuteur = user?.id === preview.created_by_id;
  const vientDeConfirmer = searchParams.confirme === "1";
  const next = cheminInvitation(params.token);
  const titre =
    preview.kind === "challenge"
      ? "Invitation à un défi"
      : preview.kind === "match"
        ? "Un match vous attend"
        : "Invitation à un tournoi";
  const scoreMatch =
    preview.kind === "match" && preview.match_score
      ? scoreInviteAffiche(preview.match_score, preview.match_vainqueur_est_auteur ?? true)
      : null;
  const formatMatch = preview.match_format_jeu as FormatJeu | null;

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">{titre}</h1>
        <Link href="/" className="pill pill--outline pill--sm">
          ← Accueil
        </Link>
      </div>
      {searchParams.erreur && (
        <div className="card" style={{ marginBottom: 20, borderColor: "var(--down)" }}>
          <p className="text-note">{searchParams.erreur}</p>
        </div>
      )}
      <div className="card stack-col">
        {vientDeConfirmer && user && !estAuteur && (
          <p>
            Merci, votre adresse email est confirmée. Votre compte est prêt
            {valable
              ? preview.kind === "challenge"
                ? " — vous pouvez accepter ce défi, ou le refuser."
                : preview.kind === "match"
                  ? " — vous pouvez valider ce score, ou refuser d'enregistrer le match."
                  : " — vous pouvez rejoindre ce tournoi."
              : "."}
          </p>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Avatar url={auteur?.avatar_url} nom={nomAffiche(auteur)} size={44} />
          <div>
            <div className="sent-name">{nomAffiche(auteur)}</div>
            <div className="text-note" title={auteur?.classement_federal ? `Classement fédéral : ${auteur.classement_federal}` : undefined}>
              ELO {formatElo(elo)}
            </div>
          </div>
        </div>
        {preview.kind === "challenge" ? (
          <p>vous défie sur Openranking.</p>
        ) : preview.kind === "match" ? (
          <p>a saisi le score d&apos;un match joué avec vous.</p>
        ) : (
          <p>
            vous invite au tournoi <strong>{preview.tournament_nom ?? "tournoi"}</strong>.
          </p>
        )}
        {preview.kind === "match" && scoreMatch && (
          <>
            <p>
              Score : <strong className="score-nowrap">{scoreMatch}</strong>
              {preview.match_abandon_par
                ? preview.match_abandon_par === "auteur"
                  ? ` — abandon de ${nomAffiche(auteur)}`
                  : " — abandon de l'adversaire"
                : preview.match_vainqueur_est_auteur
                  ? ` — victoire de ${nomAffiche(auteur)}`
                  : " — victoire de l'invité"}
            </p>
            {preview.match_date_jouee && (
              <p className="text-note">Joué le {formatDate(preview.match_date_jouee)}.</p>
            )}
            {formatMatch && <p className="text-note">{libelleFormatJeu(formatMatch)}.</p>}
            {user && !estAuteur && eloInvite !== null && (
              <p className="text-note">
                Votre cote de départ : ELO {formatElo(eloInvite)}. C&apos;est cette cote qui servira
                au calcul si vous validez.
              </p>
            )}
            {!user && valable && (
              <p className="text-note">
                Votre cote de départ sera calculée à l&apos;inscription (classement fédéral, ou 1100
                par défaut).
              </p>
            )}
          </>
        )}
        {preview.challenge_message && <div className="challenge-message">{preview.challenge_message}</div>}
        {preview.match_message_score && <div className="challenge-message">{preview.match_message_score}</div>}
        <p className="text-note">
          {valable
            ? `Valable jusqu'au ${formatDate(preview.expires_at)}.`
            : preview.statut === "reclaimee"
              ? "Cette invitation a déjà été utilisée."
              : "Cette invitation n'est plus valable."}
        </p>

        {estAuteur && valable && preview.kind !== "match" && (
          <>
            <p className="text-note">C&apos;est votre invitation — envoyez ce lien à la personne visée.</p>
            <InvitationLinkBox link={`${(await siteOrigin())}${next}`} title={titre} />
          </>
        )}
        {estAuteur && valable && preview.kind === "match" && (
          <p className="text-note">C&apos;est votre invitation — l&apos;adversaire l&apos;a reçue par email.</p>
        )}

        {!user && valable && (
          <div className="field-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <Link href={`/signup?next=${encodeURIComponent(next)}`} className="pill pill--primary">
              Créer un compte
            </Link>
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="pill pill--outline">
              Se connecter
            </Link>
            {preview.kind === "match" && (
              <form action={refuserMatch}>
                <input type="hidden" name="token" value={params.token} />
                <button className="btn-link" type="submit">
                  Je ne m&apos;inscris pas
                </button>
              </form>
            )}
          </div>
        )}

        {user && !estAuteur && valable && preview.kind === "match" && (
          <div className="field-row" style={{ alignItems: "center" }}>
            <form action={repondre}>
              <input type="hidden" name="token" value={params.token} />
              <button className="pill pill--primary" type="submit" name="decision" value="valider">
                Valider le score
              </button>
            </form>
            <form action={refuserMatch}>
              <input type="hidden" name="token" value={params.token} />
              <button className="pill pill--outline" type="submit">
                Refuser
              </button>
            </form>
          </div>
        )}

        {user && !estAuteur && valable && preview.kind !== "match" && (
          <form action={repondre}>
            <input type="hidden" name="token" value={params.token} />
            {preview.kind === "challenge" ? (
              <div className="field-row" style={{ alignItems: "center" }}>
                <button className="pill pill--primary" type="submit" name="decision" value="accepter">
                  Accepter le défi
                </button>
                <button className="pill pill--outline" type="submit" name="decision" value="refuser">
                  Refuser
                </button>
              </div>
            ) : (
              <button className="pill pill--primary" type="submit" name="decision" value="rejoindre">
                Rejoindre le tournoi
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
