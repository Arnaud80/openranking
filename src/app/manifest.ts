import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${SITE_NAME} — Classement ELO du tennis amateur`,
    short_name: SITE_NAME,
    description:
      "Classement ELO gratuit et transparent pour le tennis amateur : défis, scores, tournois.",
    lang: "fr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Alignés sur les tokens --bg / --primary de globals.css.
    background_color: "#f4f6f0",
    theme_color: "#123f2b",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-1024.png", sizes: "1024x1024", type: "image/png" },
    ],
  };
}
