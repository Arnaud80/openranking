import { SignupForm } from "@/components/signup-form";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";
import { canonique, IS_INDEXABLE } from "@/lib/seo";
import { cheminInterneSur } from "@/lib/safe-redirect";

export const metadata = {
  ...canonique("/signup"),
  title: "Créer un compte",
  description:
    "Créez votre compte Openranking en une minute : déclarez votre classement fédéral, obtenez votre ELO de départ et défiez des joueurs de votre niveau. Gratuit.",
};

export default async function SignupPage({ searchParams }: { searchParams: { next?: string } }) {
  const bareme = await getBaremeClassementFederal();
  const next = cheminInterneSur(searchParams.next);
  return <SignupForm bareme={bareme} next={next} facebookArriveBientot={IS_INDEXABLE} />;
}
