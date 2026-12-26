"use client";
import {useCallback,useState} from "react";
import { RechercheLieu, type ResultatOptions } from "./recherche-lieu";
import { EncartFichePublique } from "./encart-fiche-publique";
import { DerniersMatchsCarousel, type DernierMatchPublic } from "./derniers-matchs-carousel";

const EXEMPLES_MATCHS: DernierMatchPublic[] = [
  { id: "demo-match-1", score: "6-4 3-6 7-5", dateLabel: "20 juillet 2026", vainqueurId: "demo-camille", perdantId: "demo-nicolas", nomVainqueur: "Camille Martin", nomPerdant: "Nicolas Petit", abandon: false },
  { id: "demo-match-2", score: "6-2 6-3", dateLabel: "18 juillet 2026", vainqueurId: "demo-lea", perdantId: "demo-camille", nomVainqueur: "Léa Bernard", nomPerdant: "Camille Martin", abandon: false },
  { id: "demo-match-3", score: "6-0 2-1", dateLabel: "15 juillet 2026", vainqueurId: "demo-nicolas", perdantId: "demo-lea", nomVainqueur: "Nicolas Petit", nomPerdant: "Léa Bernard", abandon: true },
  { id: "demo-match-4", score: "6-4 3-6 10-6", dateLabel: "12 juillet 2026", vainqueurId: "demo-camille", perdantId: "demo-nicolas", nomVainqueur: "Camille Martin", nomPerdant: "Nicolas Petit", abandon: false },
];

export function DesignSystemMatchsExamples() {
  return <DerniersMatchsCarousel matchs={EXEMPLES_MATCHS} liensJoueurs={false} />;
}

export function DesignSystemMatchsCompactExample() {
  return <DerniersMatchsCarousel matchs={EXEMPLES_MATCHS} liensJoueurs={false} compact />;
}

export function DesignSystemMatchsGrilleExample() {
  return <div className="stats-grid stats-grid--quatre">
    <div className="stat-tile"><div className="stat-value">50</div><div className="eyebrow stat-label">Joueurs</div></div>
    <div className="stat-tile"><div className="stat-value">213</div><div className="eyebrow stat-label">Matchs joués</div></div>
    <div className="stat-tile"><div className="stat-value">6</div><div className="eyebrow stat-label">Tournois créés</div></div>
    <DerniersMatchsCarousel matchs={EXEMPLES_MATCHS} liensJoueurs={false} compact />
  </div>;
}

export function DesignSystemExamples(){
 const [confirme,setConfirme]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 return <div className="ds-examples"><div className="ds-action-row"><button className="pill pill--accent" type="button" onClick={()=>setMessage("Action principale sélectionnée.")}>Action principale</button><button className="pill pill--outline" type="button" onClick={()=>setMessage("Action annulée.")}>Annuler</button><button className="pill pill--accent" disabled>Indisponible</button></div>
 <div className="form-stack ds-form-example"><label htmlFor="ds-email">Libellé du champ</label><input id="ds-email" type="email" placeholder="Exemple de saisie"/><p className="text-note">Une aide lisible, commune aux formulaires.</p><button className="cta cta--accent" type="button" onClick={()=>setMessage("Action pleine largeur sélectionnée.")}>Action pleine largeur</button></div>
 <label className="ds-check"><input type="checkbox" checked={confirme} onChange={e=>setConfirme(e.target.checked)}/> Je confirme l’action de démonstration</label>
 <button className={`pill pill--accent${busy?" pill--loading":""}`} disabled={!confirme||busy} onClick={async()=>{setBusy(true);setMessage("");await new Promise(r=>setTimeout(r,700));setBusy(false);setMessage("Démonstration enregistrée. Aucune donnée envoyée.");}}>{busy&&<span className="spinner" aria-hidden="true"/>}{busy?"Enregistrement…":"Enregistrer"}</button>
 <p role="status" className="text-note">{message||"Cochez la case pour activer le bouton."}</p><p className="field-error">Exemple d’erreur : vérifiez la valeur saisie.</p></div>;
}


export function DesignSystemLieuExamples() {
  const [texte, setTexte] = useState("");
  const [etat, setEtat] = useState("normal");
  const [choix, setChoix] = useState("");
  const rechercher = useCallback(async (q: string): Promise<ResultatOptions<string>> => {
    await new Promise(r => setTimeout(r, etat === "attente" ? 2500 : 150));
    if (etat === "erreur") return { ok: false, erreur: "La recherche est indisponible. Réessayez." };
    if (etat === "vide") return { ok: true, options: [] };
    const villes = ["Saint-Maur-des-Fossés", "Saint-Maur"];
    return { ok: true, options: villes.filter(v => v.toLowerCase().startsWith(q.toLowerCase())).map((v, i) => ({ id: String(i), libelle: v, detail: i ? "Indre (36)" : "Val-de-Marne (94)", valeur: v })) };
  }, [etat]);
  return <div className="stack-col">
    <label className="field"><span>État de démonstration</span><select value={etat} onChange={e => { setEtat(e.target.value); setChoix(""); }}>
      <option value="normal">Repos et suggestions</option><option value="attente">Chargement</option><option value="vide">Aucun résultat</option><option value="erreur">Erreur et réessai</option><option value="inactif">Désactivé</option>
    </select></label>
    {choix ? <div className="lieu-resume lieu-resume--choix"><p role="status">Ville choisie : {choix}</p><button className="pill pill--outline" onClick={() => setChoix("")}>Modifier</button></div> : <fieldset className="lieu-groupe" disabled={etat === "inactif"}><RechercheLieu label="Ville du club" aide="Exemple : Saint-Maur. Aucune donnée envoyée." valeur={texte} onChange={setTexte} rechercher={rechercher} choisir={setChoix} actif={etat !== "inactif"}/></fieldset>}
  </div>;
}

/** Issue #292 : encart « fiche club publique » affiché dans le formulaire de création. */
export function DesignSystemEncartFichePublique() {
  return <div className="stack-col">
    <EncartFichePublique quand="à la validation de votre inscription" />
    <p className="text-note">Variante .encart-info (issue #292) : explique que la création publie une fiche publique dans l’annuaire, et quand elle est créée. Le moment s’adapte à la surface (inscription, profil, tournoi).</p>
  </div>;
}
