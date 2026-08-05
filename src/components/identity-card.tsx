"use client";

import { AutosaveTextField } from "./autosave-text-field";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

export function IdentityCard({
  pseudoInitial,
  prenomInitial,
  nomInitial,
  savePseudo,
  savePrenom,
  saveNom,
}: {
  pseudoInitial: string;
  prenomInitial: string;
  nomInitial: string;
  savePseudo: (value: string) => Promise<SaveResult>;
  savePrenom: (value: string) => Promise<SaveResult>;
  saveNom: (value: string) => Promise<SaveResult>;
}) {
  const { status, message, run } = useSectionStatus();

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Identité</h2>
        <SectionStatusBadge status={status} />
      </div>
      <div className="stack-col" style={{ maxWidth: 420, marginTop: 16 }}>
        <label className="field">
          <span>Pseudo</span>
          <AutosaveTextField ariaLabel="Pseudo" defaultValue={pseudoInitial} save={savePseudo} run={run} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Prénom</span>
            <AutosaveTextField ariaLabel="Prénom" defaultValue={prenomInitial} save={savePrenom} run={run} />
          </label>
          <label className="field">
            <span>Nom</span>
            <AutosaveTextField ariaLabel="Nom" defaultValue={nomInitial} save={saveNom} run={run} />
          </label>
        </div>
        <SectionStatusError status={status} message={message} />
      </div>
    </>
  );
}
