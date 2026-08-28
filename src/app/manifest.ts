import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Classement ELO du tennis amateur`,
    short_name: SITE_NAME,
    description:
      "Classement ELO gratuit et transparent pour le tennis amateur : défis, scores, tournois.",
    lang: "fr",
    start_url: "/",
    display: "standalone",
    // Alignés sur les tokens --bg / --primary de globals.css.
    background_color: "#f4f6f0",
    theme_color: "#123f2b",
    icons: [
      { src: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { src: "/brand/icon-1024.png", type: "image/png", sizes: "1024x1024" },
    ],
  };
}
