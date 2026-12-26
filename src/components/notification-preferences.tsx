"use client";

import { useState } from "react";
import type { SaveResult } from "./profile-status";

type Canal = "email" | "push" | "communaute";

export function NotificationPreferences({ email, push, communauteWhatsApp = false, lienCommunaute = null, save, saveCommunauteWhatsApp }: {
  email: boolean;
  push: boolean;
  /** Consentement à la communauté WhatsApp (issue #285). Optionnel : sans
   * `saveCommunauteWhatsApp`, la case n'est pas rendue (autres appels). */
  communauteWhatsApp?: boolean;
  /** Lien d'invitation, affiché uniquement quand le joueur a consenti. */
  lienCommunaute?: string | null;
  save: (canal: "email" | "push", active: boolean) => Promise<SaveResult>;
  saveCommunauteWhatsApp?: (active: boolean) => Promise<SaveResult>;
}) {
  const [valeurs, setValeurs] = useState<Record<Canal, boolean>>({
    email,
    push,
    communaute: communauteWhatsApp,
  });
  const [pending, setPending] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enregistre, setEnregistre] = useState(false);

  const canaux: { cle: Canal; label: string }[] = [
    { cle: "email", label: "Email" },
    { cle: "push", label: "Notifications navigateur" },
    ...(saveCommunauteWhatsApp ? [{ cle: "communaute" as const, label: "Communauté WhatsApp" }] : []),
  ];

  return (
    <div>
      <p className="text-note">Choisissez les notifications de votre compte, sur tous vos appareils.</p>
      {canaux.map(({ cle, label }) => (
        <label key={cle} style={{ display: "block", marginBottom: 12 }}>
          <input type="checkbox" role="switch" checked={valeurs[cle]} disabled={pending}
            onChange={event => {
              const active = event.target.checked;
              setErreur(null);
              setEnregistre(false);
              setPending(true);
              void (async () => {
                try {
                  const result = cle === "communaute"
                    ? await saveCommunauteWhatsApp!(active)
                    : await save(cle, active);
                  if (!result.ok) { setErreur(result.erreur); return; }
                  setValeurs(v => ({ ...v, [cle]: active }));
                  setEnregistre(true);
                } catch { setErreur("Impossible d’enregistrer les préférences. Réessayez."); }
                finally { setPending(false); }
              })();
            }} /> {label}
        </label>
      ))}
      {valeurs.communaute && lienCommunaute && (
        <p className="text-note">
          Lien d&apos;invitation :{" "}
          <a href={lienCommunaute} target="_blank" rel="noreferrer">rejoindre la communauté sur WhatsApp</a>.
          {" "}Vous pouvez la quitter à tout moment depuis WhatsApp.
        </p>
      )}
      <div aria-live="polite">
        {pending && <span className="statut-chargement"><span className="spinner" aria-hidden="true" />Enregistrement…</span>}
        {enregistre && !pending && <p className="text-note">Préférences enregistrées.</p>}
        {erreur && <p className="field-error" role="alert">{erreur}</p>}
      </div>
      <p className="text-note">Ces choix concernent les défis, scores, tournois et relances. Les emails d’accès au compte restent envoyés. Les notifications navigateur nécessitent aussi l’autorisation de chaque appareil.{saveCommunauteWhatsApp ? " L’option « Communauté WhatsApp » est un consentement séparé : elle envoie le lien d’invitation par email, indépendamment des canaux ci-dessus." : ""}</p>
    </div>
  );
}
