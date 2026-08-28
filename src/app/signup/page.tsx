import { SignupForm } from "@/components/signup-form";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";
import { canonique } from "@/lib/seo";

export const metadata = {
  ...canonique("/signup"),
  title: "Créer un compte",
  description:
    "Créez votre compte Openranking en une minute : déclarez votre classement fédéral, obtenez votre ELO de départ et défiez des joueurs de votre niveau. Gratuit.",
};

export default async function SignupPage() {
  const bareme = await getBaremeClassementFederal();
  return <SignupForm bareme={bareme} />;
}
