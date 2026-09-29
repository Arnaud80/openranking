import Link from "next/link";
import { RAYONS_KM, RAYON_KM_DEFAUT, type RayonKm } from "@/lib/geo";

/**
 * Pastilles « Classement ELO » / 10–100 km. La liste par rayon remplace le
 * top ELO, elle ne le filtre pas. Sans session, une seule pastille mène à
 * la connexion, sur le rayon par défaut.
 */
export function FiltresRayon({
  base,
  rayon,
  connecte,
  className,
}: {
  /** Page qui porte le paramètre `rayon`. */
  base: "/" | "/classement";
  rayon: RayonKm | null;
  connecte: boolean;
  className?: string;
}) {
  const vers = (r: RayonKm | null) => {
    if (r == null) return base;
    return base === "/" ? `/?rayon=${r}` : `/classement?rayon=${r}`;
  };
  const autour = rayon != null;

  return (
    <div className={`pill-toggle${className ? ` ${className}` : ""}`}>
      <Link href={vers(null)} className={`pill pill--sm ${autour ? "pill--outline" : "pill--primary"}`}>
        Classement ELO
      </Link>
      {connecte ? (
        RAYONS_KM.map((r) => (
          <Link
            key={r}
            href={vers(r)}
            className={`pill pill--sm ${rayon === r ? "pill--primary" : "pill--outline"}`}
          >
            {r} km
          </Link>
        ))
      ) : (
        <Link
          href={`/login?next=${encodeURIComponent(vers(RAYON_KM_DEFAUT))}`}
          className="pill pill--sm pill--outline"
        >
          Autour de moi
        </Link>
      )}
    </div>
  );
}
