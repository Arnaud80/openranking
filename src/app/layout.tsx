import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Openranking",
  description: "Classement ELO communautaire pour le tennis amateur",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <header className="site-header">
          <span className="logo">Openranking 🎾</span>
          <nav>
            <a href="/">Accueil</a>
            <a href="/challenges">Défis</a>
            <a href="/tournaments">Tournois</a>
            <a href="/profile">Profil</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
