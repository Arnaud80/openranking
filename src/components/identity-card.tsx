"use client";

import { AutosaveTextField } from "./autosave-text-field";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

export function IdentityCard({
  prenomInitial,
  nomInitial,
  savePrenom,
  saveNom,
}: {
  prenomInitial: string;
  nomInitial: string;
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
      <p className="text-note" style={{ margin: "8px 0 16px" }}>
        Votre prénom et votre nom sont visibles dans le classement.
      </p>
      <div className="stack-col" style={{ maxWidth: 420 }}>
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
