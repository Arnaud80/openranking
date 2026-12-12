"use client";

import { useState, useEffect, useId } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rechercherAdressesAction, rechercherVillesClubAction, doublonsClubAction, enregistrerClubAction } from "@/app/clubs/actions";
import { INFORMATIONS_CLUB_VIDES, SURFACES_CLUB, type InformationsClub, type AdresseClub } from "@/lib/club-fiche";

type Ville = {code:string;nom:string;codesPostaux:string[]};
type Props = { id?: string; revision?: number; nom?: string; villeInitiale?: Ville | null; adresse?: AdresseClub | null; informations?: InformationsClub };
export function ClubForm(props: Props) {
  const router = useRouter();
  const lieuId = useId();
  const [nom, setNom] = useState(props.nom ?? "");
  const [infos, setInfos] = useState<InformationsClub>({ ...INFORMATIONS_CLUB_VIDES, ...props.informations, bureau: [], whatsappDisponible: props.informations?.whatsappDisponible ?? !!props.informations?.whatsapp });
  const [adresse, setAdresse] = useState(props.adresse ?? null);
  const [rechercheAdresse, setRechercheAdresse] = useState(props.adresse?.rue ?? "");
  const [adresses, setAdresses] = useState<AdresseClub[]>([]);
  const [doublons, setDoublons] = useState<{id:string;nom:string;commune:string}[]>([]);
  const [doublonsVerifies, setDoublonsVerifies] = useState(!!props.id);
  const [consentement, setConsentement] = useState(false);
  const [busy, setBusy] = useState("");
  const [erreur, setErreur] = useState("");
  const [erreurVille, setErreurVille] = useState("");
  const [erreurRue, setErreurRue] = useState("");
  const champ = (key: keyof InformationsClub, value: string) => setInfos(i => ({...i,[key]:value}));
  const liens = [["site","Site du club"],["reservation","Réservation des terrains"],["email","Email public du club"],["telephone","Téléphone public du club"],["facebook","Page Facebook"],["instagram","Page Instagram"]] as const;
  const [ville,setVille]=useState<Ville|null>(props.adresse?{code:props.adresse.codeCommune,nom:props.adresse.commune,codesPostaux:[props.adresse.codePostal]}:props.villeInitiale ?? null);
  const [texteVille,setTexteVille]=useState(props.adresse?.commune ?? props.villeInitiale?.nom ?? "");
  const [villes,setVilles]=useState<Ville[]>([]);
  const [rechercheVille,setRechercheVille]=useState(false),[rechercheRue,setRechercheRue]=useState(false);
  useEffect(()=>{
    if(ville||texteVille.trim().length<2)return;
    let actif=true;const timer=setTimeout(async()=>{
      setRechercheVille(true);setErreurVille("");
      try{const r=await rechercherVillesClubAction(texteVille);if(actif){setVilles(r.villes);setErreurVille(r.erreur ?? "");}}
      catch{if(actif)setErreurVille("La recherche de villes a échoué.");}finally{if(actif)setRechercheVille(false);}
    },300);return()=>{actif=false;clearTimeout(timer);};
  },[texteVille,ville]);
  useEffect(()=>{
    if(!ville||adresse||rechercheAdresse.trim().length<2)return;
    let actif=true;const timer=setTimeout(async()=>{
      setRechercheRue(true);setErreurRue("");
      try{const r=await rechercherAdressesAction(rechercheAdresse,ville.code);if(actif){setAdresses(r.adresses);setErreurRue(r.erreur ?? "");}}
      catch{if(actif)setErreurRue("La recherche de rues a échoué.");}finally{if(actif)setRechercheRue(false);}
    },300);return()=>{actif=false;clearTimeout(timer);};
  },[rechercheAdresse,ville,adresse]);
  async function verifierDoublons() {
    setBusy("doublons"); setErreur("");
    try { const r = await doublonsClubAction(nom); setDoublons(r.clubs); if(r.erreur) setErreur(r.erreur); else setDoublonsVerifies(true); }
    catch { setErreur("La recherche de doublons a échoué."); } finally {setBusy("");}
  }
  async function enregistrer(e: React.FormEvent) {
    e.preventDefault(); setErreur("");
    if(!adresse) {setErreur("Sélectionnez une adresse proposée."); return;}
    if(!doublonsVerifies) {setErreur("Vérifiez les clubs existants avant de créer cette fiche."); return;}
    setBusy("enregistrer");
    try {
      const r = await enregistrerClubAction(props.id ?? null, props.revision ?? 0, {nom, adresseId:adresse.id, adresseRecherche:rechercheAdresse, adresseCommune:ville?.code, informations:infos,consentement});
      if(r.erreur) setErreur(r.erreur);
      else if(r.id) {router.push(`/clubs/${r.id}`); router.refresh();}
    } catch {setErreur("L’enregistrement a échoué. Réessayez.");} finally {setBusy("");}
  }
  const bouton = (action:string,texte:string) => <>{busy===action && <span className="spinner" aria-hidden="true"/>}{texte}</>;
  return <form onSubmit={enregistrer} className="club-form">
    {erreur && <p role="alert" className="field-error club-editor-error">{erreur}</p>}
    <fieldset disabled={!!busy} className="club-editor-grid">
      <section className="card club-editor-identity"><div className="eyebrow">01 · Le club</div><h2 className="section-title">Identité et adresse</h2>
      <label className="field"><span>Nom du club <small className="text-note">obligatoire</small></span><input required maxLength={80} value={nom} onChange={e=>{setNom(e.target.value);if(!props.id)setDoublonsVerifies(false);}}/></label>
      {!props.id && <div>
        <button type="button" className={`pill${busy==="doublons"?" pill--loading":""}`} disabled={!!busy||nom.trim().length<2} aria-busy={busy==="doublons"} onClick={verifierDoublons}>{bouton("doublons","Vérifier les clubs existants")}</button>
        {doublonsVerifies && <div role="status">{doublons.length ? <><p>Vérifiez qu’il ne s’agit pas de l’un de ces clubs :</p><ul>{doublons.map(c=><li key={c.id}><Link href={`/clubs/${c.id}`}>{c.nom} — {c.commune}</Link></li>)}</ul><p>Si votre club est différent, poursuivez la création.</p></> : <p>Aucun club similaire trouvé.</p>}</div>}
      </div>}
      <div className="club-location-fields">
        <div><label className="field"><span>Ville <small className="text-note">obligatoire</small></span><input required autoComplete="off" value={texteVille} aria-describedby={erreurVille ? `${lieuId}-ville-erreur` : undefined} placeholder="Commencez à saisir une ville" maxLength={100} onChange={e=>{setErreur("");setErreurVille("");setErreurRue("");setTexteVille(e.target.value);setVille(null);setVilles([]);setAdresse(null);setRechercheAdresse("");setAdresses([]);setRechercheVille(false);setRechercheRue(false);}}/></label>
        {erreurVille && <p id={`${lieuId}-ville-erreur`} role="alert" className="field-error">{erreurVille}</p>}
        {rechercheVille && <p role="status" className="statut-chargement"><span className="spinner"/>Recherche des villes…</p>}
        {!!villes.length && <ul className="club-propositions" aria-label="Villes proposées">{villes.map(v=><li key={v.code}><button type="button" onClick={()=>{setErreur("");setErreurVille("");setErreurRue("");setVille(v);setTexteVille(v.nom);setVilles([]);setRechercheVille(false);}}>{v.nom} <span className="text-note">{v.codesPostaux.join(", ")}</span></button></li>)}</ul>}
        {!ville&&!rechercheVille&&!erreurVille&&texteVille.length>=2&&!villes.length&&<p className="text-note">Sélectionnez une ville dans les propositions.</p>}</div>
        <div><label className="field"><span>Rue <small className="text-note">obligatoire</small></span><input required disabled={!ville} autoComplete="off" maxLength={200} value={rechercheAdresse} aria-describedby={erreurRue ? `${lieuId}-rue-erreur` : undefined} placeholder={ville?"Commencez à saisir le nom de la rue":"Choisissez d’abord une ville"} onChange={e=>{setErreur("");setErreurRue("");setRechercheAdresse(e.target.value);setAdresse(null);setAdresses([]);setRechercheRue(false);}}/></label>
        {erreurRue && <p id={`${lieuId}-rue-erreur`} role="alert" className="field-error">{erreurRue}</p>}
        {rechercheRue && <p role="status" className="statut-chargement"><span className="spinner"/>Recherche des rues…</p>}
        {!!adresses.length && <ul className="club-propositions" aria-label="Rues proposées">{adresses.map(a=><li key={a.id}><button type="button" onClick={()=>{setErreur("");setErreurRue("");setAdresse(a);setRechercheAdresse(a.rue);setAdresses([]);setRechercheRue(false);}}>{a.rue} <span className="text-note">{a.codePostal}</span></button></li>)}</ul>}
        {ville&&!adresse&&!rechercheRue&&!erreurRue&&rechercheAdresse.length>=2&&!adresses.length&&<p className="text-note">Sélectionnez une rue de {ville.nom} dans les propositions.</p>}</div>
        <label className="field">Code postal<input value={adresse?.codePostal ?? ""} readOnly placeholder="Automatique" aria-label="Code postal déterminé automatiquement"/></label>
      </div>
      </section>
      <section className="card club-editor-contacts"><div className="eyebrow">03 · Pour vous contacter</div><h2 className="section-title">Contacts et réservation</h2>
      <p>Ces informations seront visibles de tous et pourront apparaître dans les moteurs de recherche. Utilisez uniquement des coordonnées destinées à être publiques.</p>
      <div className="club-champs">{liens.map(([key,label])=><label className="field" key={key}>{label}<input type={key==="email"?"email":["telephone","whatsapp"].includes(key)?"tel":"url"} maxLength={["telephone","whatsapp"].includes(key)?30:key==="email"?254:500} value={infos[key]} onChange={e=>champ(key,e.target.value)} placeholder={["email","telephone","whatsapp"].includes(key)?undefined:"https://"}/></label>)}</div>
      <label className="ds-check"><input type="checkbox" checked={!!infos.whatsappDisponible} onChange={e=>setInfos(i=>({...i,whatsappDisponible:e.target.checked}))}/> Le club est joignable sur WhatsApp</label><p className="text-note">Le numéro de téléphone du club sera utilisé.</p>
      </section>
      <section className="card club-editor-terrains"><div className="eyebrow">02 · Pour jouer</div><h2 className="section-title">Les installations</h2>
      <p className="text-note">Laissez vide si les installations ne sont pas connues.</p>
      {infos.terrains.map((t,index)=><div className="club-ligne" key={index}>
        <label className="field">Surface<select value={t.surface} onChange={e=>setInfos(i=>({...i,terrains:i.terrains.map((v,k)=>k===index?{...v,surface:e.target.value}:v)}))}>{SURFACES_CLUB.map(s=><option key={s}>{s}</option>)}</select></label>
        {(["couverts","exterieurs"] as const).map(key=><label className="field" key={key}>{key==="couverts"?"Couverts":"Extérieurs"}<input type="number" min={0} max={100} required value={t[key]} onChange={e=>setInfos(i=>({...i,terrains:i.terrains.map((v,k)=>k===index?{...v,[key]:Number(e.target.value)}:v)}))}/></label>)}
        <button type="button" className="pill" onClick={()=>setInfos(i=>({...i,terrains:i.terrains.filter((_,k)=>k!==index)}))}>Retirer la surface</button>
      </div>)}
      <button type="button" className="pill" disabled={infos.terrains.length>=SURFACES_CLUB.length} onClick={()=>setInfos(i=>({...i,terrains:[...i.terrains,{surface:SURFACES_CLUB.find(s=>!i.terrains.some(t=>t.surface===s)) ?? SURFACES_CLUB[0],couverts:0,exterieurs:1}]}))}>Ajouter une surface</button>
      </section>
      <section className="card club-editor-save"><label className="club-consentement"><input type="checkbox" required checked={consentement} onChange={e=>setConsentement(e.target.checked)}/> Je confirme que ces informations peuvent être publiées et autorise Openranking à publier, modifier et conserver ma contribution pour le fonctionnement du service, conformément aux <Link href="/mentions-legales" target="_blank">mentions légales</Link>.</label>
      <button type="submit" disabled={!consentement||!!busy} className={`pill pill--accent${busy==="enregistrer"?" pill--loading":""}`}>{bouton("enregistrer",props.id?"Enregistrer les modifications":"Créer la fiche du club")}</button> <Link className="pill pill--outline ds-cancel" href={props.id?`/clubs/${props.id}`:"/clubs"}>Annuler</Link>
      </section>
    </fieldset>
  </form>;
}
