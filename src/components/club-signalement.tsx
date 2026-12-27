"use client";
import { useState } from "react";
import { signalerClubAction } from "@/app/clubs/actions";

export function ClubSignalement({id}: {id:string}) {
  const [ouvert,setOuvert]=useState(false), [motif,setMotif]=useState(""), [busy,setBusy]=useState(false), [message,setMessage]=useState("");
  return <section className="club-signalement"><button type="button" className="pill" onClick={()=>setOuvert(!ouvert)} aria-expanded={ouvert}>Signaler une erreur ou un abus</button>{ouvert && <form onSubmit={async e=>{
    e.preventDefault();setBusy(true);setMessage("");
    try {const r=await signalerClubAction(id,motif);setMessage(r.erreur ?? "Votre signalement a été enregistré. Merci.");if(r.ok){setMotif("");setOuvert(false);}}
    catch {setMessage("Le signalement n’a pas pu être envoyé. Réessayez.");} finally {setBusy(false);}
  }}><label className="field">Décrivez le problème (doublon, information incorrecte, demande d’archivage…)<textarea required minLength={10} maxLength={2000} value={motif} onChange={e=>setMotif(e.target.value)}/></label><button type="submit" className={`pill pill--accent${busy?" pill--loading":""}`} disabled={busy} aria-busy={busy}>{busy && <span className="spinner" aria-hidden="true"/>}Envoyer le signalement</button></form>}{message && <p role="status">{message}</p>}</section>;
}
