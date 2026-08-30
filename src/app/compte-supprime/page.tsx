import Link from "next/link";
import { canonique } from "@/lib/seo";

export const metadata = {
  ...canonique("/compte-supprime"),
  robots: { index: false, follow: false },
  title: "Compte supprimé",
  description: "Confirmation de suppression de compte.",
};

export default function CompteSupprimePage() {
  return (
    <div>
      <h1>Compte supprimé</h1>
      <p>
        Votre compte a été supprimé. Vos informations personnelles ont été effacées et vous ne
        pouvez plus vous connecter avec ce compte.
      </p>
      <p>
        <Link href="/">Retour à l&apos;accueil</Link>
      </p>
    </div>
  );
}
