import { HOTES_IMAGES_DISTANTES } from "./src/lib/image-hosts.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Le formulaire de contact (/contact) envoie jusqu'à 3 captures d'écran en
    // base64 (~1,5 Mo binaire chacune, +33 % d'encodage) dans sa Server
    // Action ; le défaut (1 Mo) ferait échouer tout envoi avec image.
    // Réglage global faute de granularité par action — les bornes
    // applicatives (MAX_IMAGES/MAX_TAILLE_DATAURL, src/lib/contact.ts) limitent
    // la charge réelle bien en dessous.
    serverActions: { bodySizeLimit: "8mb" },
  },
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
      {
        source: "/classement",
        destination: "/",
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
    // Hôtes Supabase lus depuis SUPABASE_IMAGE_HOSTS (virgules) pour ne pas
    // exposer les refs de projet dans le code source public.
    const hotesSupabase = (process.env.SUPABASE_IMAGE_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter((h) => h.length > 0 && h.endsWith(".supabase.co"))
      .map((h) => `https://${h}`);
    const hotesImages = [
      ...hotesSupabase,
      "https://lh3.googleusercontent.com",
      "https://platform-lookaside.fbsbx.com",
      "https://*.fbcdn.net",
      "https://pbs.twimg.com",
      "https://abs.twimg.com",
    ].join(" ");
    const localSupabase = process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321"
      || process.env.NEXT_PUBLIC_SUPABASE_URL === "http://localhost:54321";
    const origineLocale = localSupabase ? " http://127.0.0.1:54321 http://localhost:54321" : "";
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      `img-src 'self' data: ${hotesImages}${origineLocale}`,
      "font-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      // `next dev` évalue ses bundles via eval() (source maps) : sans
      // 'unsafe-eval', le JS client entier échoue au chargement en local et
      // AUCUNE page n'est hydratée (boutons morts, formulaires inertes) —
      // constaté le 2026-09-06, présent depuis l'ajout de la CSP (019).
      // 'unsafe-eval' reste strictement limité au dev. Les domaines Cloudflare
      // autorisent le beacon manuel, rendu uniquement en production dans le layout.
      process.env.NODE_ENV === "development"
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com"
        : "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
      `connect-src 'self' https://*.supabase.co https://cloudflareinsights.com${origineLocale}`,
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
        // Le service worker doit être revalidé à chaque visite, sinon un
        // téléphone garde une ancienne version qui n'affiche pas les notifications.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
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
