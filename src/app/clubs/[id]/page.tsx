import { ClubEditLink } from "@/components/club-edit-link";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { lireFicheClub, auteurFicheClub, indicateursClubs } from "@/lib/club-annuaire";
import { INFORMATIONS_CLUB_VIDES } from "@/lib/club-fiche";
import { lienContact } from "@/lib/format";
import { canonique } from "@/lib/seo";
import { ClubSignalement } from "@/components/club-signalement";
import { createClient } from "@/lib/supabase/server";
const lire=cache(lireFicheClub);
export async function generateMetadata({params}:{params:Promise<{id:string}>}) {
  const {id}=await params, club=await lire(id);
  if(!club) return {title:"Club introuvable",robots:{index:false,follow:false}};
  return {...canonique(`/clubs/${id}`),title:`${club.nom} — Tennis à ${club.commune}`,description:`${club.nom} à ${club.commune} ${club.code_postal ? `(${club.code_postal})` : ""} : adresse, terrains, contacts et réservation.`};
}
export default async function ClubPage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params, c=await lire(id);if(!c)notFound();
  const [auteur,supabase]=await Promise.all([auteurFicheClub(c.updated_by,c.revision),createClient()]);
  const {data:{user}}=await supabase.auth.getUser();
  const i={...INFORMATIONS_CLUB_VIDES,...c.informations};
  const liens=[[i.site,"Site du club"],[i.reservation,"Réserver un terrain"],[i.facebook,"Facebook"],[i.instagram,"Instagram"]];
  const stats=(await indicateursClubs([c])).get(id)!;
  const total=i.terrains.reduce((sum,t)=>sum+t.couverts+t.exterieurs,0);
  const couverts=i.terrains.reduce((sum,t)=>sum+t.couverts,0);
  return <article className="page page--wide club-detail">
    <Link href="/clubs" className="club-back">← Tous les clubs</Link>
    <header className="club-detail-hero">
      <div><div className="eyebrow">Club de tennis · {c.commune}</div><h1 className="page-title">{c.nom}</h1><p className="club-address">{c.adresse?.label ?? [c.code_postal,c.commune].filter(Boolean).join(" ")}</p></div>
      {!c.edition_suspendue && <ClubEditLink id={id} nom={c.nom}/>}
      <div className="club-detail-stats"><div><strong>{stats.joueurs}</strong><span>joueurs Openranking</span></div><div><strong>{i.terrains.length?total:"—"}</strong><span>terrains</span></div><div><strong>{i.terrains.length?couverts:"—"}</strong><span>couverts</span></div>{stats.distance!==null && <div><strong>{stats.distance===0?"< 1":stats.distance} <small>km</small></strong><span>de votre lieu de jeu</span></div>}</div>
    </header>
    <div className="club-detail-grid">
      <section className="card club-installations"><div className="eyebrow">Pour jouer</div><h2 className="section-title">Les installations</h2>
        {i.terrains.length?<div className="club-court-list">{i.terrains.map(t=><div key={t.surface} className="club-court"><span className="club-court-icon" aria-hidden="true">▤</span><div><h3>{t.surface}</h3><p className="text-note">{t.couverts} couvert{t.couverts>1?"s":""} · {t.exterieurs} extérieur{t.exterieurs>1?"s":""}</p></div><strong>{t.couverts+t.exterieurs}</strong></div>)}</div>:<p className="text-note">Les installations restent à renseigner.</p>}
        {!c.adresse && <p className="text-note">L’adresse précise reste à compléter.</p>}
      </section>
      <section className="card club-practical"><div className="eyebrow">Préparer votre visite</div><h2 className="section-title">Informations pratiques</h2>
        {i.reservation && <a className="cta cta--accent" href={i.reservation} target="_blank" rel="noreferrer">Réserver un terrain ↗</a>}
        <div className="club-contact-list">{liens.filter(([url,label])=>url && label!=="Réserver un terrain").map(([url,label])=><a href={url} key={label} target="_blank" rel="noreferrer">{label}<span aria-hidden="true">↗</span></a>)}
        {i.email && <a href={`mailto:${i.email}`}>{i.email}<span aria-hidden="true">↗</span></a>}
        {i.telephone && <a href={`tel:${i.telephone.replace(/[^+\d]/g,"")}`}>{i.telephone}<span aria-hidden="true">↗</span></a>}
        {i.whatsapp && <a href={lienContact("whatsapp",i.whatsapp) ?? undefined} target="_blank" rel="noreferrer">WhatsApp<span aria-hidden="true">↗</span></a>}
        </div>{!liens.some(([url])=>url)&&!i.email&&!i.telephone&&!i.whatsapp&&<p className="text-note">Les contacts restent à renseigner.</p>}
      </section>
    </div>
    <footer className="club-detail-footer"><p className="text-note">Fiche collaborative · Mise à jour le {new Intl.DateTimeFormat("fr-FR",{dateStyle:"long",timeZone:"Europe/Paris"}).format(new Date(c.updated_at))} par {auteur}.</p>
      {c.edition_suspendue && <p className="text-note">Les modifications sont temporairement suspendues.</p>}
      {user?<ClubSignalement id={id}/>:<p className="text-note"><Link href={`/login?next=${encodeURIComponent(`/clubs/${id}`)}`}>Signaler une erreur</Link> · <Link href="/contact">Nous contacter</Link></p>}
    </footer>
  </article>;
}
