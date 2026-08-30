import { HOTES_IMAGES_DISTANTES } from "./src/lib/image-hosts.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    // Liste partagée avec src/components/avatar.tsx — cf. src/lib/image-hosts.mjs.
    remotePatterns: HOTES_IMAGES_DISTANTES,
    // Les avatars sont rendus à 30/36/44/56 px CSS ; on ne génère que les
    // largeurs réellement utiles (×1 et ×2) au lieu du jeu par défaut.
    imageSizes: [32, 48, 64, 96, 112],
  },
  async redirects() {
    return [
      {
        source: "/comment-ca-marche",
        destination: "/aide#classement-elo",
        permanent: true,
      },
    ];
  },
  async headers() {
    // Content-Security-Policy : `script-src`/`style-src` autorisent
    // 'unsafe-inline' car Next (App Router) injecte des scripts inline de
    // hydratation sans nonce, et l'app utilise de nombreux attributs `style`
    // inline. Le durcissement réellement utile ici : frame-ancestors 'none'
    // (anti-clickjacking sur les actions destructives en un clic), object-src
    // 'none', base-uri 'self', et un img-src/connect-src restreints. Passer à
    // un CSP à nonce (script-src strict) est un chantier séparé (middleware),
    // volontairement hors de ce lot.
    const hotesImages = [
      "https://uydypocljqfjrloupiea.supabase.co",
      "https://dldrcvloqomuyovbwcem.supabase.co",
      "https://lh3.googleusercontent.com",
      "https://platform-lookaside.fbsbx.com",
      "https://*.fbcdn.net",
    ].join(" ");
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      `img-src 'self' data: ${hotesImages}`,
      "font-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self' https://*.supabase.co",
    ].join("; ");

    return [
      {
        // En-têtes de sécurité sur toutes les routes.
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), interest-cohort=()" },
        ],
      },
      {
        // Ressources statiques de public/ : elles n'ont pas d'empreinte dans
        // leur nom (contrairement aux fichiers de /_next/static, déjà en
        // immutable), donc rien ne les met en cache sans cette règle.
        //
        // Volontairement limité à /brand : ne PAS ajouter icon.svg,
        // favicon.ico ni apple-icon.png ici — ce sont des routes de métadonnées
        // servies par Next, qui pose déjà son propre Cache-Control, et une
        // règle ici produit deux en-têtes concurrents sur la même réponse.
        source: "/brand/:chemin*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, immutable" }],
      },
    ];
  },
};

export default nextConfig;
