import Link from "next/link";
import { listerFichesClubs, indicateursClubs, distanceClubsDisponible, CLUBS_PAR_PAGE } from "@/lib/club-annuaire";
import { canonique } from "@/lib/seo";
import { ClubEditLink } from "@/components/club-edit-link";
import { SURFACES_CLUB } from "@/lib/club-fiche";
import { RAYONS_KM } from "@/lib/geo";
import type { TerrainClub } from "@/lib/club-fiche";
export const metadata = { ...canonique("/clubs"), title:"Clubs de tennis", description:"Trouvez un club de tennis, ses terrains, ses coordonnées et ses informations pratiques." };
export const dynamic = "force-dynamic";
export default async function ClubsPage({searchParams}: {searchParams:Promise<{q?:string;page?:string;surface?:string;rayon?:string;tri?:string}>}) {
  const params=await searchParams;
  const q=(typeof params.q==="string"?params.q:"").slice(0,60);
  const page=Math.max(1,Math.min(10000,Number.parseInt(params.page ?? "1",10)||1));
  const distanceDisponible=await distanceClubsDisponible();
  const surface=(SURFACES_CLUB as readonly string[]).includes(params.surface ?? "")?params.surface!:"";
  const rayon=distanceDisponible && (RAYONS_KM as readonly number[]).includes(Number(params.rayon))?Number(params.rayon):null;
  const tri: "nom"|"nom_desc"|"distance"|"distance_desc" = params.tri==="nom_desc"?"nom_desc": distanceDisponible && (params.tri==="distance"||params.tri==="distance_desc")?params.tri:"nom";
  const triHref=(col:"nom"|"distance")=>`/clubs?${new URLSearchParams({q,surface,rayon:rayon?String(rayon):"",tri:tri===col?`${col}_desc`:col})}`;
  const fleche=(col:"nom"|"distance")=>tri===col?"↑":tri===`${col}_desc`?"↓":"↕";
  const {clubs,total}=await listerFichesClubs(q,page,{surface,rayon,tri});
  const indicateurs=await indicateursClubs(clubs);
  const href=(p:number)=>`/clubs?${new URLSearchParams({q,surface,rayon:rayon?String(rayon):"",tri,page:String(p)})}`;
  return <div className="page page--wide clubs-directory">
    <header className="page-head"><div><div className="eyebrow">Le tennis près de chez vous</div><h1 className="page-title">Les clubs</h1><p className="text-muted">Trouvez votre prochain terrain de jeu.</p></div><Link className="pill pill--accent" href="/clubs/nouveau">+ Ajouter un club</Link></header>
    <section className="card ranking-card" aria-label="Annuaire des clubs">
      <div className="ranking-head"><h2 className="section-title section-title--sm">Annuaire des clubs <span className="badge badge--soft">{total}</span></h2></div>
      <form action="/clubs" className="club-search-bar club-search-bar--advanced">
        <input type="hidden" name="tri" value={tri}/>
        <label className="field club-filter-search" htmlFor="recherche-clubs">Rechercher un club<input id="recherche-clubs" name="q" maxLength={60} defaultValue={q} type="search" placeholder="Nom du club, ville ou code postal"/></label>
        <label className="field">Surface<select name="surface" defaultValue={surface}><option value="">Toutes les surfaces</option>{SURFACES_CLUB.map(s=><option key={s}>{s}</option>)}</select></label>
        <label className="field">Distance maximale<select name="rayon" defaultValue={rayon ?? ""} disabled={!distanceDisponible}><option value="">Toute distance</option>{RAYONS_KM.map(r=><option key={r} value={r}>{r} km</option>)}</select></label>

        <button className="pill pill--accent" type="submit">Appliquer</button>{(q||surface||rayon||tri!=="nom") && <Link href="/clubs" className="text-note">Réinitialiser</Link>}
        {!distanceDisponible && <p className="text-note club-filter-help">Pour trier ou filtrer par distance, <Link href="/login?next=/clubs">connectez-vous</Link> et renseignez votre lieu de jeu dans <Link href="/profile">Mon profil</Link>.</p>}
      </form>
      <div role="table" aria-label="Clubs de tennis">
        <div role="row" className="ranking-cols club-ranking-cols"><span role="columnheader" aria-sort={tri==="nom"?"ascending":tri==="nom_desc"?"descending":"none"}><Link href={triHref("nom")} className="column-sort">Club <span aria-hidden="true">{fleche("nom")}</span></Link></span><span role="columnheader">Joueurs</span><span role="columnheader" aria-sort={tri==="distance"?"ascending":tri==="distance_desc"?"descending":"none"}>{distanceDisponible?<Link href={triHref("distance")} className="column-sort">Distance <span aria-hidden="true">{fleche("distance")}</span></Link>:<span title="Connectez-vous et renseignez votre lieu de jeu">Distance</span>}</span><span role="columnheader">Terrains / surfaces</span><span role="columnheader" className="sr-only">Modifier</span></div>
        {clubs.map(c=>{
          const stats=indicateurs.get(c.id)!;
          const terrains=(c.informations?.terrains ?? []) as TerrainClub[];
          const nombre=terrains.reduce((sum,t)=>sum+t.couverts+t.exterieurs,0);
          return <div role="row" className="ranking-row club-ranking-row" key={c.id}>
            <div role="cell" className="club-identity"><span className="club-monogram" aria-hidden="true">{c.nom.replace(/^Club Démo — /,"").slice(0,2).toUpperCase()}</span><div><Link className="name" href={`/clubs/${c.id}`}>{c.nom}</Link><div className="text-note">{c.code_postal} {c.commune}</div></div></div>
            <div role="cell" className="club-number"><strong>{stats.joueurs}</strong><span className="club-mobile-label"> joueurs</span></div>
            <div role="cell" className="club-distance">{stats.distance===null?<span className="text-note" title="Connectez-vous et indiquez votre lieu de jeu pour voir la distance">—</span>:stats.distance===0?"< 1 km":`${stats.distance} km`}</div>
            <div role="cell" className="club-surfaces">{terrains.length?<><strong>{nombre} terrain{nombre>1?"s":""}</strong><span className="text-note">{terrains.map(t=>`${t.couverts+t.exterieurs} ${t.surface.toLocaleLowerCase("fr")}`).join(" · ")}</span></>:<span className="text-note">Non renseignés</span>}</div>
            <div role="cell" className="club-row-edit">{!c.edition_suspendue && <ClubEditLink id={c.id} nom={c.nom}/>}</div>
          </div>;
        })}
      </div>
      {!clubs.length && <p className="club-empty">Aucun club trouvé. Essayez une autre ville ou ajoutez votre club.</p>}
      <div className="ranking-pagination"><span className="ranking-pagination-meta">{total} club{total>1?"s":""} · {CLUBS_PAR_PAGE} par page · Page {page}</span><nav aria-label="Pages de clubs" className="ranking-pagination-links">{page>1 && <Link className="pill" href={href(page-1)}>Précédent</Link>}{page*CLUBS_PAR_PAGE<total && <Link className="pill" href={href(page+1)}>Suivant</Link>}</nav></div>
    </section><p className="text-note club-directory-note">Distances à vol d’oiseau depuis votre lieu de jeu, disponibles après connexion. Effectifs : joueurs Openranking rattachés au club.</p>
  </div>;
}
