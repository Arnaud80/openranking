import { ImageResponse } from "next/og";

export const alt = "Openranking — Classement ELO du tennis amateur";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Image de partage (Open Graph / Twitter), générée à la volée par next/og —
 * aucune dépendance ni fichier binaire à maintenir. Couleurs alignées sur les
 * tokens --primary / --accent de globals.css.
 */
export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 90px",
          background: "#123f2b",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginBottom: 46 }}>
          <div style={{ width: 34, height: 46, borderRadius: 6, background: "#d9e64e" }} />
          <div style={{ width: 34, height: 88, borderRadius: 6, background: "#d9e64e" }} />
          <div style={{ width: 34, height: 66, borderRadius: 6, background: "#d9e64e" }} />
        </div>
        <div style={{ display: "flex", fontSize: 82, fontWeight: 800, letterSpacing: -2 }}>
          <span style={{ color: "#d9e64e" }}>OPEN</span>
          <span>RANKING</span>
        </div>
        <div style={{ display: "flex", fontSize: 40, marginTop: 26, lineHeight: 1.3 }}>
          Le classement ELO du tennis amateur
        </div>
        <div style={{ display: "flex", fontSize: 27, marginTop: 18, color: "#c3d3c6" }}>
          Gratuit, transparent et mixte · openranking.fr
        </div>
      </div>
    ),
    size
  );
}
