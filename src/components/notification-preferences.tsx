"use client";

import { useState } from "react";
import type { SaveResult } from "./profile-status";

export function NotificationPreferences({ email, push, save }: {
  email: boolean;
  push: boolean;
  save: (canal: "email" | "push", active: boolean) => Promise<SaveResult>;
}) {
  const [valeurs, setValeurs] = useState({ email, push });
  const [pending, setPending] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  return (
    <div>
      <p className="text-note">Choisissez les notifications de votre compte, sur tous vos appareils.</p>
      {(["email", "push"] as const).map(canal => (
        <label key={canal} style={{ display: "block", marginBottom: 12 }}>
          <input type="checkbox" role="switch" checked={valeurs[canal]} disabled={pending}
            onChange={event => {
              const active = event.target.checked;
              setErreur(null);
              setEnregistre(false);
              setPending(true);
              void (async () => {
                try {
                  const result = await save(canal, active);
                  if (!result.ok) { setErreur(result.erreur); return; }
                  setValeurs(v => ({ ...v, [canal]: active }));
                  setEnregistre(true);
                } catch { setErreur("Impossible d’enregistrer les préférences. Réessayez."); }
                finally { setPending(false); }
              })();
            }} /> {canal === "email" ? "Email" : "Notifications navigateur"}
        </label>
      ))}
      <div aria-live="polite">
        {pending && <span className="statut-chargement"><span className="spinner" aria-hidden="true" />Enregistrement…</span>}
        {enregistre && !pending && <p className="text-note">Préférences enregistrées.</p>}
        {erreur && <p className="field-error" role="alert">{erreur}</p>}
      </div>
      <p className="text-note">Ces choix concernent les défis, scores, tournois et relances. Les emails d’accès au compte restent envoyés. Les notifications navigateur nécessitent aussi l’autorisation de chaque appareil.</p>
    </div>
  );
}
