import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Openranking",
  description: "Classement ELO communautaire pour le tennis amateur",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const isProduction = process.env.VERCEL_ENV === "production";

  return (
    <html lang="fr">
      <body>
        <header className={`site-header${isProduction ? "" : " site-header--preprod"}`}>
          <a href="/" className="logo">
            Openranking 🎾
            {!isProduction && <span className="env-badge">PRÉPROD</span>}
          </a>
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
