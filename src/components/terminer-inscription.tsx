"use client";

import { useState } from "react";
import { ChoixLieu } from "@/components/choix-lieu";
import { normaliserNomPersonne } from "@/lib/format";
import type { CommuneTrouvee, SaisieCodePostal, SaisieLieu } from "@/lib/geocodage";
import type { ResultatSaisieLieu } from "@/lib/lieu-joueur";
import type { ResultatVilles } from "@/lib/communes-geo";
import type { ClubConnu } from "@/lib/geo";

type Sexe = "F" | "M";
type PreferenceMixite = "peu_importe" | "non_mixte";

export type SaisieInscription = {
  prenom: string;
  nom: string;
  sexe: Sexe;
  preferenceMixite: PreferenceMixite;
  classementFederal: string;
  lieu: SaisieLieu;
  suite: string | null;
};

type Resultat =
  | { ok: true }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

/**
 * Même champs obligatoires que l'inscription par email, sur une colonne
 * centrée. Un seul envoi : tant qu'il n'a pas abouti, le middleware garde
 * le joueur sur cette page.
 */
export function TerminerInscription({
  prenomInitial,
  nomInitial,
  sexeInitial,
  preferenceMixiteInitial,
  classementInitial,
  classementOptions,
  suite,
  rechercher,
  rechercherVilles,
  resoudre,
  terminer,
}: {
  prenomInitial: string;
  nomInitial: string;
  sexeInitial: Sexe | "";
  preferenceMixiteInitial: PreferenceMixite;
  classementInitial: string;
  classementOptions: { value: string; label: string }[];
  suite: string | null;
  rechercher: (texte: string) => Promise<{ ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string }>;
  rechercherVilles: (q: string) => Promise<ResultatVilles>;
  resoudre: (saisie: SaisieCodePostal) => Promise<ResultatSaisieLieu>;
  terminer: (saisie: SaisieInscription) => Promise<Resultat>;
}) {
  const [prenom, setPrenom] = useState(prenomInitial);
  const [nom, setNom] = useState(nomInitial);
  const [sexe, setSexe] = useState<Sexe | "">(sexeInitial);
  const [preferenceMixite, setPreferenceMixite] = useState<PreferenceMixite>(preferenceMixiteInitial);
  const [classementFederal, setClassementFederal] = useState(classementInitial);
  const [lieu, setLieu] = useState<SaisieLieu | null>(null);
  const [communes, setCommunes] = useState<CommuneTrouvee[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const formErrors: string[] = [];
    const prenomNet = normaliserNomPersonne(prenom, "prénom");
    const nomNet = normaliserNomPersonne(nom, "nom");
    if (!prenomNet.ok) formErrors.push(prenomNet.erreur);
    if (!nomNet.ok) formErrors.push(nomNet.erreur);
    if (!sexe) formErrors.push("Le genre est obligatoire.");
    if (!lieu || lieu.ancre === null) formErrors.push("Indiquez votre club ou votre ville.");
    if (formErrors.length > 0 || !prenomNet.ok || !nomNet.ok || !sexe || !lieu || lieu.ancre === null) {
      setErrors(formErrors);
      return;
    }

    setLoading(true);
    setErrors([]);
    try {
      const result = await terminer({
        prenom: prenomNet.valeur,
        nom: nomNet.valeur,
        sexe,
        preferenceMixite,
        classementFederal,
        lieu,
        suite,
      });
      if (!result.ok) {
        setCommunes(result.communes ?? []);
        setErrors([result.erreur]);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="form-stack">
      <div className="field-row">
        <label className="field">
          <span>Prénom</span>
          <input type="text" value={prenom} onChange={(e) => setPrenom(e.target.value)} required />
        </label>
        <label className="field">
          <span>Nom</span>
          <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} required />
        </label>
      </div>

      <div className="field">
        <span>Genre</span>
        <div className="pill-toggle">
          <button
            type="button"
            className={`pill pill--sm ${sexe === "F" ? "pill--primary" : "pill--outline"}`}
            onClick={() => setSexe("F")}
          >
            Féminin
          </button>
          <button
            type="button"
            className={`pill pill--sm ${sexe === "M" ? "pill--primary" : "pill--outline"}`}
            onClick={() => setSexe("M")}
          >
            Masculin
          </button>
        </div>
        <p className="text-note">
          Cette information est utilisée uniquement pour indiquer à vos partenaires s&apos;il s&apos;agit
          d&apos;une rencontre mixte ou non.
        </p>
      </div>

      <div className="field">
        <span>Je souhaite participer à des rencontres :</span>
        <div className="pill-toggle">
          <button
            type="button"
            className={`pill pill--sm ${preferenceMixite === "peu_importe" ? "pill--primary" : "pill--outline"}`}
            onClick={() => setPreferenceMixite("peu_importe")}
          >
            Mixtes ou non-mixtes (peu importe)
          </button>
          <button
            type="button"
            className={`pill pill--sm ${preferenceMixite === "non_mixte" ? "pill--primary" : "pill--outline"}`}
            onClick={() => setPreferenceMixite("non_mixte")}
          >
            Uniquement non-mixtes (contre des personnes du même sexe)
          </button>
        </div>
      </div>

      <div className="field">
        <span>Lieu de jeu</span>
        <ChoixLieu
          rechercher={rechercher}
          rechercherVilles={rechercherVilles}
          communes={communes}
          onChange={setLieu}
          onCodePostalModifie={() => setCommunes([])}
          resoudre={resoudre}
          quandCreationFiche="à l’enregistrement"
        />
      </div>

      <label className="field" htmlFor="classement-completion">
        <span>Classement fédéral (facultatif)</span>
        <select
          id="classement-completion"
          value={classementFederal}
          onChange={(e) => setClassementFederal(e.target.value)}
        >
          {classementOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-note form-help">
        Sert uniquement à calculer votre ELO de départ. Modifiable ensuite tant que vous n&apos;avez pas
        encore joué de match.
      </p>

      {errors.length > 0 && (
        <ul className="form-errors" role="alert">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      <button className={`cta cta--accent${loading ? " pill--loading" : ""}`} type="submit" disabled={loading} aria-busy={loading}>
        {loading && <span className="spinner" aria-hidden="true" />}
        {loading ? "Enregistrement…" : "Terminer l'inscription"}
      </button>
    </form>
  );
}
