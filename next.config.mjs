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
    return [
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
