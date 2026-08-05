"use client";

import { AutosaveSelectField } from "./autosave-select-field";
import { AutosaveTextField } from "./autosave-text-field";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

export function LicenseCard({
  classementInitial,
  classementOptions,
  numeroLicenceInitial,
  saveClassement,
  saveNumeroLicence,
}: {
  classementInitial: string;
  classementOptions: { value: string; label: string }[];
  numeroLicenceInitial: string;
  saveClassement: (value: string) => Promise<SaveResult>;
  saveNumeroLicence: (value: string) => Promise<SaveResult>;
}) {
  const { status, message, run } = useSectionStatus();

  // Filet de sécurité pour une valeur existante antérieure au passage en
  // liste déroulante (ex. saisie libre qui ne correspond à aucun classement
  // du barème) : on l'ajoute telle quelle plutôt que de la faire disparaître
  // silencieusement derrière "Non communiqué".
  const options = classementOptions.some((o) => o.value === classementInitial)
    ? classementOptions
    : [{ value: classementInitial, label: `${classementInitial} (valeur existante)` }, ...classementOptions];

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
          <AutosaveSelectField
            ariaLabel="Classement fédéral"
            defaultValue={classementInitial}
            options={options}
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
