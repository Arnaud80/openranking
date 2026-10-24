import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveInvitationToken } from "@/lib/tournaments";

/** Point d'entrée du lien d'inscription partageable : ne rend pas sa propre
 * UI (auparavant une mini-page dupliquant une partie des infos déjà visibles
 * sur /tournaments/[id]) — résout juste le token puis redirige vers la page
 * tournoi complète, qui affiche déjà tout (participants, lien, etc.) et sait
 * proposer le bouton "Rejoindre" via ?join=<token> (cf. rejoindreViaLien
 * dans tournaments/[id]/page.tsx). */
export const metadata = { robots: { index: false, follow: false } };

export default async function JoinTournamentPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const resolved = await resolveInvitationToken(params.token);
  if (!resolved) {
    return (
      <div className="page page--narrow">
        <div className="page-head">
          <h1 className="page-title">Lien invalide</h1>
          <Link href="/" className="pill pill--outline pill--sm">
            ← Accueil
          </Link>
        </div>
        <p className="text-note">
          Ce lien d&apos;inscription n&apos;est plus valide. <Link href="/tournaments">Voir les tournois</Link>
        </p>
      </div>
    );
  }

  redirect(`/tournaments/${resolved.tournamentId}?join=${params.token}`);
}
