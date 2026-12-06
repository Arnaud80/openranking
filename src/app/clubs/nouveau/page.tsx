import Link from "next/link";
import { verifierContributeurClub } from "../actions";
import { ClubForm } from "@/components/club-form";
export const metadata={title:"Ajouter un club",robots:{index:false,follow:false}};
export default async function NouveauClubPage() {
  try {await verifierContributeurClub();} catch(e) {return <div className="page page--wide club-editor-page"><h1 className="page-title">Ajouter un club</h1><p>{e instanceof Error?e.message:"Accès indisponible."}</p><p><Link href="/login?next=/clubs/nouveau">Se connecter</Link> · <Link href="/profile?next=/clubs/nouveau">Mon profil</Link> · <Link href="/clubs">Annuaire</Link></p></div>;}
  return <div className="page page--wide club-editor-page"><h1 className="page-title">Ajouter un club</h1><p>La fiche sera publique dès sa publication. Vous pouvez contribuer jusqu’à 10 fois par jour.</p><ClubForm/></div>;
}
