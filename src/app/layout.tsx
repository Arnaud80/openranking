import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import Script from "next/script";
import { redirect } from "next/navigation";
import { Archivo } from "next/font/google";
import { createClient, utilisateurCourant } from "@/lib/supabase/server";
import { HeaderNav } from "@/components/header-nav";
import { HeaderMenu } from "@/components/header-menu";
import { initiales, nomAffiche } from "@/lib/format";
import { IS_INDEXABLE, SITE_NAME, SITE_URL } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { PhotoProfil } from "@/components/avatar";
import { InstallerApplication } from "@/components/installer-application";
import { MemoriserMethodeAuth } from "@/components/derniere-methode-auth";
import { MesureAudience } from "@/components/mesure-audience";
import { methodeDepuisIdentites } from "@/lib/methode-auth";
import { designSystemLocal } from "@/lib/design-system-access";
import packageJson from "../../package.json";
import "./globals.css";

async function seDeconnecter() {
  "use server";
  const supabase = (await createClient());
  await supabase.auth.signOut();
  redirect("/");
}

const archivo = Archivo({
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

const DESCRIPTION =
  "Classement ELO gratuit et transparent pour le tennis amateur : défiez des joueurs de votre niveau, " +
  "enregistrez vos scores, suivez votre progression et organisez vos tournois.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — Classement ELO du tennis amateur`,
    // Les pages filles n'ont plus qu'à déclarer leur titre court : le suffixe
    // « — Openranking » est ajouté automatiquement.
    template: `%s — ${SITE_NAME}`,
  },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "classement ELO tennis",
    "tennis amateur",
    "classement tennis",
    "défi tennis",
    "tournoi tennis amateur",
    "partenaire de tennis",
  ],
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: SITE_NAME,
    title: `${SITE_NAME} — Classement ELO du tennis amateur`,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — Classement ELO du tennis amateur`,
    description: DESCRIPTION,
  },
  // Préprod et previews sont derrière le SSO Vercel, mais on pose le noindex
  // explicitement plutôt que de s'en remettre à cette protection.
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "default",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  icons: {
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180" }],
  },
  robots: IS_INDEXABLE
    ? {
        index: true,
        follow: true,
        googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
      }
    : { index: false, follow: false },
  verification: process.env.GOOGLE_SITE_VERIFICATION
    ? { google: process.env.GOOGLE_SITE_VERIFICATION }
    : undefined,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const isProduction = IS_INDEXABLE;

  const supabase = (await createClient());
  const user = await utilisateurCourant();
  const methodeAuth = user
    ? methodeDepuisIdentites(
        user.identities,
        typeof user.app_metadata?.provider === "string" ? user.app_metadata.provider : null
      )
    : null;

  let nomJoueur: string | null = null;
  let avatarUrl: string | null = null;
  if (user) {
    const { data: profil } = await supabase
      .from("users")
      .select("prenom, nom, avatar_url, is_deleted")
      .eq("id", user.id)
      .maybeSingle();
    nomJoueur = profil ? nomAffiche(profil) : user.email ?? null;
    avatarUrl = profil?.avatar_url ?? null;
  }

  return (
    <html lang="fr">
      <body className={archivo.className}>
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "WebSite",
                "@id": `${SITE_URL}/#website`,
                url: SITE_URL,
                name: SITE_NAME,
                description: DESCRIPTION,
                inLanguage: "fr-FR",
                publisher: { "@id": `${SITE_URL}/#organization` },
              },
              {
                "@type": "SportsOrganization",
                "@id": `${SITE_URL}/#organization`,
                name: SITE_NAME,
                url: SITE_URL,
                sport: "Tennis",
                email: "contact@openranking.fr",
              },
            ],
          }}
        />
        <header className="site-header">
          <div className="brand">
            <Link href="/" className="brand-link">
              <Image src="/icon.svg" alt="" width={26} height={26} className="brand-ball" aria-hidden="true" priority />
              <span className="brand-wordmark">
                <span className="brand-wordmark-prefix">OPEN</span>
                <span>RANKING</span>
              </span>
            </Link>
            {!isProduction && <span className="env-badge">PRÉPROD</span>}
          </div>
          <HeaderNav className="main-nav nav-inline" />
          <div className="header-right">
            <span className="sport-chip">
              <span className="dot" aria-hidden="true" />
              Tennis
            </span>
            {user && (
              <Link href="/profile" className="header-avatar" title="Mon profil">
                {avatarUrl ? <PhotoProfil url={avatarUrl} taille={36} /> : initiales(nomJoueur)}
              </Link>
            )}
            {user ? (
              <span className="header-action-inline">
                <form action={seDeconnecter}>
                  <button type="submit" className="header-action" style={{ cursor: "pointer" }}>
                    Déconnexion
                  </button>
                </form>
              </span>
            ) : (
              <>
                <Link href="/signup" className="header-action header-action--accent">
                  Rejoindre
                </Link>
                <Link href="/login" className="header-action header-action--login">
                  Se connecter
                </Link>
              </>
            )}
            <HeaderMenu>
              <summary className="header-menu-btn" aria-label="Menu">
                ☰
              </summary>
              <div className="header-menu-panel">
                <HeaderNav className="header-menu-nav" />
                {user ? (
                  <form action={seDeconnecter}>
                    <button type="submit">Déconnexion</button>
                  </form>
                ) : (
                  <>
                    <Link href="/signup">Rejoindre</Link>
                    <Link href="/login">Se connecter</Link>
                  </>
                )}
              </div>
            </HeaderMenu>
          </div>
        </header>
        <MemoriserMethodeAuth methode={methodeAuth} />
        {isProduction ? <MesureAudience /> : null}
        {/* Cloudflare utilise son propre beacon : le filtre `/i/…` et le refus
            Vercel ci-dessus ne s'y appliquent pas (choix produit assumé). */}
        {isProduction ? (
          <Script
            id="cloudflare-web-analytics"
            type="module"
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon='{"token": "282bb1ff50194750bed3785fe7ec422a"}'
            strategy="afterInteractive"
          />
        ) : null}
        <InstallerApplication
          variante="bandeau"
          clePublique={process.env.VAPID_PUBLIC_KEY ?? ""}
          connecte={!!user}
        />
        <main>{children}</main>
        {/* Maillage interne : c'est ce bloc, présent sur chaque page, qui
            transmet de l'autorité aux pages éditoriales — sans lui elles ne
            seraient liées depuis nulle part. */}
        <nav className="footer-nav" aria-label="Plan du site">
          <Link href="/">Classement ELO</Link>
          <Link href="/tournaments">Tournois</Link>
          <Link href="/clubs">Clubs</Link>
          <Link href="/aide">Aide</Link>
          <Link href="/classement-elo-tennis">Le classement ELO au tennis</Link>
          <Link href="/equivalence-classement-fft-elo">Équivalence FFT / ELO</Link>
          <Link href="/trouver-un-partenaire-de-tennis">Trouver un partenaire</Link>
          <Link href="/tournois-tennis-amateur">Organiser un tournoi</Link>
          <Link href="/contact">Contact</Link>
        </nav>
        <footer className="site-footer">
          <span>Openranking v{packageJson.version} — classement ELO communautaire, mixte, gratuit et transparent.</span>
          <span className="footer-links">
            <a href="https://ko-fi.com/openranking" target="_blank" rel="noopener noreferrer">
              ☕ Payer un café
            </a>
            <Link href="/mentions-legales">Mentions légales</Link>
            {user && designSystemLocal() && <Link href="/system-design">System Design</Link>}
          </span>
        </footer>
      </body>
    </html>
  );
}
