import Link from "next/link";
import type { RayonKm } from "@/lib/geo";
import {
  hrefClassement,
  nbPages,
  pagePrecedente,
  pageSuivante,
  pagesAffichees,
  type PageClassement,
} from "@/lib/classement-page";

/**
 * Pagination du classement sur l'accueil,
 * classement ELO comme liste par rayon. Les liens réinitialisent la page
 * quand on change un filtre : les filtres ne reprennent pas `page`.
 *
 * Sans `?page=`, un joueur classé est centré dans la fenêtre. `retourPosition`
 * ramène à cette vue après une navigation explicite. La page 1 est alors
 * `?page=1`, pour ne pas la confondre avec ce centrage.
 */
export function PaginationClassement({
  offset,
  total,
  taille,
  base,
  rayon,
  ville = null,
  club = null,
  joueur = null,
  retourPosition,
  pageUneExplicite = false,
}: {
  offset: number;
  total: number;
  taille: number;
  base: PageClassement;
  rayon: RayonKm | null;
  ville?: string | null;
  club?: string | null;
  joueur?: string | null;
  /** Lien « Ma position », absent sur la vue déjà centrée et sans session. */
  retourPosition?: string | null;
  /**
   * La page 1 s'écrit `?page=1` : l'URL sans paramètre centre le joueur
   * connecté, elle ne montre plus le haut du classement.
   */
  pageUneExplicite?: boolean;
}) {
  const pages = nbPages(total, taille);
  if (total <= taille && !retourPosition) return null;

  const debut = total === 0 ? 0 : offset + 1;
  const fin = Math.min(offset + taille, total);
  const pageDebut = Math.floor(offset / taille) + 1;
  const pageCourante = offset % taille === 0 ? pageDebut : null;
  const visibles = pagesAffichees(pageCourante ?? pageDebut, pages);
  const precedente = pagePrecedente(offset, taille);
  const suivante = pageSuivante(offset, taille, total);
  const hrefPage = (page: number) => hrefClassement(base, page, rayon, { pageUneExplicite, ville, club, joueur });

  return (
    <nav className="ranking-pagination" aria-label="Pagination du classement">
      <p className="ranking-pagination-meta">
        {debut}–{fin} sur {total}
      </p>
      <div className="ranking-pagination-links">
        {retourPosition && (
          <Link className="pill pill--sm pill--accent" href={retourPosition}>
            Ma position
          </Link>
        )}
        {precedente != null ? (
          <Link className="pill pill--sm pill--outline" href={hrefPage(precedente)} rel="prev">
            Précédent
          </Link>
        ) : (
          <span className="pill pill--sm pill--outline ranking-page--off" aria-disabled="true">
            Précédent
          </span>
        )}
        {visibles.map((item, index) =>
          item === "…" ? (
            <span key={`trou-${index}`} className="ranking-page-gap" aria-hidden="true">
              …
            </span>
          ) : item === pageCourante ? (
            <span key={item} className="pill pill--sm pill--primary" aria-current="page">
              {item}
            </span>
          ) : (
            <Link key={item} className="pill pill--sm pill--outline" href={hrefPage(item)}>
              {item}
            </Link>
          )
        )}
        {suivante != null ? (
          <Link className="pill pill--sm pill--outline" href={hrefPage(suivante)} rel="next">
            Suivant
          </Link>
        ) : (
          <span className="pill pill--sm pill--outline ranking-page--off" aria-disabled="true">
            Suivant
          </span>
        )}
      </div>
    </nav>
  );
}
