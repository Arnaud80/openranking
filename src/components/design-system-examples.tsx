"use client";
import {useState} from "react";
export function DesignSystemExamples(){
 const [confirme,setConfirme]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 return <div className="ds-examples"><div className="ds-action-row"><button className="pill pill--accent" type="button" onClick={()=>setMessage("Action principale sélectionnée.")}>Action principale</button><button className="pill pill--outline" type="button" onClick={()=>setMessage("Action annulée.")}>Annuler</button><button className="pill pill--accent" disabled>Indisponible</button></div>
 <div className="form-stack ds-form-example"><label htmlFor="ds-email">Libellé du champ</label><input id="ds-email" type="email" placeholder="Exemple de saisie"/><p className="text-note">Une aide lisible, commune aux formulaires.</p><button className="cta cta--accent" type="button" onClick={()=>setMessage("Action pleine largeur sélectionnée.")}>Action pleine largeur</button></div>
 <label className="ds-check"><input type="checkbox" checked={confirme} onChange={e=>setConfirme(e.target.checked)}/> Je confirme l’action de démonstration</label>
 <button className={`pill pill--accent${busy?" pill--loading":""}`} disabled={!confirme||busy} onClick={async()=>{setBusy(true);setMessage("");await new Promise(r=>setTimeout(r,700));setBusy(false);setMessage("Démonstration enregistrée. Aucune donnée envoyée.");}}>{busy&&<span className="spinner" aria-hidden="true"/>}{busy?"Enregistrement…":"Enregistrer"}</button>
 <p role="status" className="text-note">{message||"Cochez la case pour activer le bouton."}</p><p className="field-error">Exemple d’erreur : vérifiez la valeur saisie.</p></div>;
}
