"use client";

import { useState } from "react";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

type Sexe = "F" | "M";
type PreferenceMixite = "peu_importe" | "non_mixte";

/** Genre + préférence de mixité — deux champs indépendants (pas de garde-fou
 * croisé comme contact_prefere dans CoordonneesAutosave), mais regroupés sous
 * un seul statut de carte, même pattern. Chaque pilule sauvegarde
 * immédiatement au clic, comme le moyen de contact préféré. */
export function GenrePreferencesCard({
  sexeInitial,
  preferenceMixiteInitial,
  saveSexe,
  savePreferenceMixite,
}: {
  sexeInitial: Sexe | "";
  preferenceMixiteInitial: PreferenceMixite;
  saveSexe: (sexe: Sexe) => Promise<SaveResult>;
  savePreferenceMixite: (valeur: PreferenceMixite) => Promise<SaveResult>;
}) {
  const [sexe, setSexe] = useState<Sexe | "">(sexeInitial);
  const [preferenceMixite, setPreferenceMixite] = useState<PreferenceMixite>(preferenceMixiteInitial);
  const { status, message, run } = useSectionStatus();

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Catégorie de rencontre</h2>
        <SectionStatusBadge status={status} />
      </div>

      <div className="field" style={{ marginTop: 8 }}>
        <span>Votre catégorie</span>
        <div className="pill-toggle">
          <button
            type="button"
            className={`pill pill--sm ${sexe === "F" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setSexe("F");
              run(() => saveSexe("F"));
            }}
          >
            Féminin
          </button>
          <button
            type="button"
            className={`pill pill--sm ${sexe === "M" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setSexe("M");
              run(() => saveSexe("M"));
            }}
          >
            Masculin
          </button>
        </div>
        <p className="text-note">
          Cette information est utilisée uniquement pour indiquer à vos partenaires s&apos;il s&apos;agit
          d&apos;une rencontre mixte ou non.
        </p>
      </div>

      <div className="field" style={{ marginTop: 16 }}>
        <span>Je souhaite participer à des rencontres :</span>
        <div className="pill-toggle">
          <button
            type="button"
            className={`pill pill--sm ${preferenceMixite === "peu_importe" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setPreferenceMixite("peu_importe");
              run(() => savePreferenceMixite("peu_importe"));
            }}
          >
            Mixtes ou non-mixtes (peu importe)
          </button>
          <button
            type="button"
            className={`pill pill--sm ${preferenceMixite === "non_mixte" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setPreferenceMixite("non_mixte");
              run(() => savePreferenceMixite("non_mixte"));
            }}
          >
            Uniquement non-mixtes (contre des personnes du même sexe)
          </button>
        </div>
      </div>

      <SectionStatusError status={status} message={message} />
    </>
  );
}
