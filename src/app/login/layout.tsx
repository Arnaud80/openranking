import type { Metadata } from "next";

/**
 * Titre et noindex de /login. Le formulaire est un Client Component ; ce
 * layout ne sert qu'à poser les métadonnées.
 */
export const metadata: Metadata = {
  title: "Connexion",
  robots: { index: false, follow: false },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
