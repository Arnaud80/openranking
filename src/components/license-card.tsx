"use client";

import { AutosaveTextField } from "./autosave-text-field";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

export function LicenseCard({
  classementInitial,
  numeroLicenceInitial,
  saveClassement,
  saveNumeroLicence,
}: {
  classementInitial: string;
  numeroLicenceInitial: string;
  saveClassement: (value: string) => Promise<SaveResult>;
  saveNumeroLicence: (value: string) => Promise<SaveResult>;
}) {
  const { status, message, run } = useSectionStatus();

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Licence fédérale (tennis)</h2>
        <SectionStatusBadge status={status} />
      </div>
      <p className="text-note" style={{ margin: "0 0 16px" }}>
        Ces informations servent uniquement à calculer votre ELO de départ. Une fois le profil
        sportif créé, seul le résultat de vos matchs fait évoluer votre ELO. Le numéro de licence
        n&apos;est jamais visible par les autres joueurs.
      </p>
      <div className="field-row">
        <label className="field">
          <span>Classement fédéral</span>
          <AutosaveTextField
            ariaLabel="Classement fédéral"
            placeholder="ex: 15/1, NC, 30/2..."
            defaultValue={classementInitial}
            save={saveClassement}
            run={run}
          />
        </label>
        <label className="field">
          <span>Numéro de licence</span>
          <AutosaveTextField
            ariaLabel="Numéro de licence FFT"
            placeholder="Numéro de licence FFT"
            defaultValue={numeroLicenceInitial}
            save={saveNumeroLicence}
            run={run}
          />
        </label>
      </div>
      <SectionStatusError status={status} message={message} />
    </>
  );
}
