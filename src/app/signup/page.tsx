import { chercherVillesLieu } from "@/lib/communes-geo";
import { SignupForm } from "@/components/signup-form";
import { rechercherClubs } from "@/lib/clubs";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";
import type { SaisieLieu } from "@/lib/geocodage";
import { verifierSaisieLieu } from "@/lib/lieu-joueur";
import { canonique, IS_INDEXABLE } from "@/lib/seo";
import { cheminInterneSur } from "@/lib/safe-redirect";

async function rechercherClubsInscription(texte: string) {
  "use server";
  return rechercherClubs(texte);
}

async function rechercherVillesInscription(texte: string) {
  "use server";
  return chercherVillesLieu(texte);
}

async function preparerLieuInscription(saisie: SaisieLieu) {
  "use server";
  return verifierSaisieLieu(saisie);
}

export const metadata = {
  ...canonique("/signup"),
  title: "Créer un compte",
  description:
    "Créez votre compte Openranking en une minute : déclarez votre classement fédéral, obtenez votre ELO de départ et défiez des joueurs de votre niveau. Gratuit.",
};

export default async function SignupPage(props: { searchParams: Promise<{ next?: string }> }) {
  const searchParams = await props.searchParams;
  const bareme = await getBaremeClassementFederal();
  const next = cheminInterneSur(searchParams.next);
  return (
    <SignupForm
      bareme={bareme}
      next={next}
      facebookArriveBientot={IS_INDEXABLE}
      rechercherClubs={rechercherClubsInscription}
      rechercherVilles={rechercherVillesInscription}
      preparerLieu={preparerLieuInscription}
    />
  );
}
