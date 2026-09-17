import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { acceptChallenge, refuseChallenge } from "@/lib/challenges";
import { claimInvitation, cheminInvitation, getInvitationPreview, invitationEncoreValable } from "@/lib/invitations";
import { confirmRegistration } from "@/lib/tournaments";
import { formatElo, formatDate, nomAffiche } from "@/lib/format";
import { getPublicProfiles } from "@/lib/public-profiles";
import { InvitationLinkBox } from "@/components/invitation-link-box";
import { Avatar } from "@/components/avatar";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { siteOrigin } from "@/lib/site";

export const metadata = { robots: { index: false, follow: false } };

async function repondre(formData: FormData) {
  "use server";
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const token = String(formData.get("token") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(cheminInvitation(token))}`);
  }
  let resultat: { kind: "challenge" | "tournament"; resource_id: string };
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

export default async function InvitationPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams: { erreur?: string; confirme?: string };
}) {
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

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const profils = await getPublicProfiles([preview.created_by_id, user?.id]);
  const auteur = profils.get(preview.created_by_id);
  const { data: eloRow } = await supabase
    .from("sport_profiles")
    .select("elo_rating")
    .eq("user_id", preview.created_by_id)
    .eq("sport", "tennis")
    .maybeSingle();
  const elo = eloRow ? Number(eloRow.elo_rating) : ELO_INITIAL_PAR_DEFAUT;
  const valable = invitationEncoreValable(preview);
  const estAuteur = user?.id === preview.created_by_id;
  const vientDeConfirmer = searchParams.confirme === "1";
  const next = cheminInvitation(params.token);
  const titre = preview.kind === "challenge" ? "Invitation à un défi" : "Invitation à un tournoi";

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
        ) : (
          <p>
            vous invite au tournoi <strong>{preview.tournament_nom ?? "tournoi"}</strong>.
          </p>
        )}
        {preview.challenge_message && <div className="challenge-message">{preview.challenge_message}</div>}
        <p className="text-note">
          {valable
            ? `Valable jusqu'au ${formatDate(preview.expires_at)}.`
            : preview.statut === "reclaimee"
              ? "Cette invitation a déjà été utilisée."
              : "Cette invitation n'est plus valable."}
        </p>

        {estAuteur && valable && (
          <>
            <p className="text-note">C&apos;est votre invitation — envoyez ce lien à la personne visée.</p>
            <InvitationLinkBox link={`${siteOrigin()}${next}`} title={titre} />
          </>
        )}

        {!user && valable && (
          <div className="field-row" style={{ alignItems: "center" }}>
            <Link href={`/signup?next=${encodeURIComponent(next)}`} className="pill pill--primary">
              Créer un compte
            </Link>
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="pill pill--outline">
              Se connecter
            </Link>
          </div>
        )}

        {user && !estAuteur && valable && (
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
