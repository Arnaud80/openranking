import Link from "next/link";

export const metadata = {
  title: "Compte supprimé — Openranking",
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
