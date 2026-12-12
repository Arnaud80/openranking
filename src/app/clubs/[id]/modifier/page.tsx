import Link from "next/link";
import { notFound } from "next/navigation";
import { verifierContributeurClub } from "../../actions";
import { lireFicheClub } from "@/lib/club-annuaire";
import { ClubForm } from "@/components/club-form";
export const metadata={title:"Modifier un club",robots:{index:false,follow:false}};
export default async function ModifierClubPage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params,club=await lireFicheClub(id);if(!club)notFound();
  try {await verifierContributeurClub();} catch(e) {return <div className="page page--wide club-editor-page"><h1 className="page-title">Modifier {club.nom}</h1><p>{e instanceof Error?e.message:"Accès indisponible."}</p><p><Link href={`/login?next=${encodeURIComponent(`/clubs/${id}/modifier`)}`}>Se connecter</Link> · <Link href="/profile">Mon profil</Link> · <Link href={`/clubs/${id}`}>Retour au club</Link></p></div>;}
  if(club.edition_suspendue)return <div className="page page--wide club-editor-page"><h1>{club.nom}</h1><p>Les modifications de cette fiche sont suspendues.</p><Link href={`/clubs/${id}`}>Retour au club</Link></div>;
  return <div className="page page--wide club-editor-page"><Link className="club-back" href={`/clubs/${id}`}>← Retour à la fiche</Link><header className="page-head"><div><div className="eyebrow">Fiche collaborative</div><h1 className="page-title">Modifier {club.nom}</h1><p className="text-note">Mettez à jour les informations utiles aux joueurs. Les modifications sont publiées immédiatement.</p></div></header><ClubForm id={id} nom={club.nom} revision={club.revision} adresse={club.adresse} villeInitiale={club.code_commune ? {code:club.code_commune,nom:club.commune,codesPostaux:club.code_postal ? [club.code_postal] : []} : null} informations={club.informations}/></div>;
}
