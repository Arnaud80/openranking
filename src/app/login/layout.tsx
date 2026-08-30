import type { Metadata } from "next";

/**
 * `src/app/login/page.tsx` est un Client Component ("use client"), qui ne peut
 * donc pas exporter de `metadata` — d'où ce layout minimal, dont c'est le seul
 * rôle. Page de connexion : aucune valeur pour un moteur de recherche.
 */
export const metadata: Metadata = {
  title: "Connexion",
  robots: { index: false, follow: false },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
