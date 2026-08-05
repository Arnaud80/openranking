"use client";

import { useEffect, useRef, useState } from "react";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";

type CoordonneesInput = {
  telephone: string;
  whatsappMemeNumero: boolean;
  facebook: string;
  contactPrefere: string;
};

const OPTIONS_CONTACT_PREFERE: { valeur: string; libelle: string }[] = [
  { valeur: "email", libelle: "Email" },
  { valeur: "telephone", libelle: "Téléphone" },
  { valeur: "whatsapp", libelle: "WhatsApp" },
  { valeur: "facebook", libelle: "Facebook" },
];

/** Téléphone, WhatsApp, Facebook et moyen de contact préféré s'enregistrent
 * comme un seul groupe (pas un champ à la fois) : la validation du moyen
 * préféré (src/app/profile/page.tsx, modifierCoordonnees) doit voir l'état
 * courant des quatre champs à la fois, pas une valeur isolée potentiellement
 * désynchronisée du reste — d'où aussi un seul statut de carte pour les
 * quatre plutôt qu'un statut par champ. */
export function CoordonneesAutosave({
  email,
  telephoneInitial,
  whatsappInitial,
  facebookInitial,
  contactPrefereInitial,
  save,
}: {
  email: string;
  telephoneInitial: string;
  whatsappInitial: boolean;
  facebookInitial: string;
  contactPrefereInitial: string;
  save: (input: CoordonneesInput) => Promise<SaveResult>;
}) {
  const [telephone, setTelephone] = useState(telephoneInitial);
  const [whatsappMemeNumero, setWhatsappMemeNumero] = useState(whatsappInitial);
  const [facebook, setFacebook] = useState(facebookInitial);
  const [contactPrefere, setContactPrefere] = useState(contactPrefereInitial);
  const { status, message, run } = useSectionStatus();
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const lastSavedRef = useRef<CoordonneesInput>({
    telephone: telephoneInitial,
    whatsappMemeNumero: whatsappInitial,
    facebook: facebookInitial,
    contactPrefere: contactPrefereInitial,
  });

  function memeInput(a: CoordonneesInput, b: CoordonneesInput) {
    return (
      a.telephone === b.telephone &&
      a.whatsappMemeNumero === b.whatsappMemeNumero &&
      a.facebook === b.facebook &&
      a.contactPrefere === b.contactPrefere
    );
  }

  function flush(next: CoordonneesInput) {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (memeInput(next, lastSavedRef.current)) return;
    lastSavedRef.current = next;
    run(() => save(next));
  }

  function schedule(next: CoordonneesInput, delay: number) {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => flush(next), delay);
  }

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Coordonnées de contact</h2>
        <SectionStatusBadge status={status} />
      </div>
      <p className="text-note" style={{ margin: "8px 0 16px" }}>
        Téléphone, WhatsApp et Facebook sont facultatifs — ils permettent à vos partenaires de jeu
        de vous contacter. Choisissez le moyen que vous préférez qu&apos;on utilise ; il sera
        visible par les autres joueurs connectés.
      </p>
      <div className="stack-col" style={{ maxWidth: 420 }}>
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} disabled />
          <span className="text-note">
            Cet email est aussi votre email de connexion — pour le changer, changez votre email de
            connexion.
          </span>
        </label>
        <label className="field">
          <span>Téléphone</span>
          <input
            type="tel"
            value={telephone}
            onChange={(e) => {
              setTelephone(e.target.value);
              schedule({ telephone: e.target.value, whatsappMemeNumero, facebook, contactPrefere }, 700);
            }}
            onBlur={() => flush({ telephone, whatsappMemeNumero, facebook, contactPrefere })}
          />
        </label>
        <label className="field-checkbox">
          <input
            type="checkbox"
            checked={whatsappMemeNumero}
            onChange={(e) => {
              setWhatsappMemeNumero(e.target.checked);
              schedule({ telephone, whatsappMemeNumero: e.target.checked, facebook, contactPrefere }, 0);
            }}
          />
          Ce numéro est aussi disponible sur WhatsApp
        </label>
        <label className="field">
          <span>Pseudo Facebook</span>
          <input
            type="text"
            placeholder="ex: arnaud.duhamel"
            value={facebook}
            onChange={(e) => {
              setFacebook(e.target.value);
              schedule({ telephone, whatsappMemeNumero, facebook: e.target.value, contactPrefere }, 700);
            }}
            onBlur={() => flush({ telephone, whatsappMemeNumero, facebook, contactPrefere })}
          />
        </label>

        <div className="field">
          <span>Moyen de contact préféré</span>
          <div className="pill-toggle">
            {OPTIONS_CONTACT_PREFERE.map(({ valeur, libelle }) => (
              <button
                key={valeur}
                type="button"
                className={`pill pill--sm ${contactPrefere === valeur ? "pill--primary" : "pill--outline"}`}
                onClick={() => {
                  setContactPrefere(valeur);
                  schedule({ telephone, whatsappMemeNumero, facebook, contactPrefere: valeur }, 0);
                }}
              >
                {libelle}
              </button>
            ))}
          </div>
        </div>

        <SectionStatusError status={status} message={message} />
      </div>
    </>
  );
}
