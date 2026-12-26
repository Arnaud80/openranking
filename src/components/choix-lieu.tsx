"use client";

import { useEffect, useRef, useState } from "react";
import { ClubLieuChamps } from "./club-lieu-champs";
import { useValeurAutofill } from "./code-postal-autofill";
import type { AncreGeo } from "@/lib/geo";
import type {
  CommuneTrouvee,
  SaisieCodePostal,
  SaisieLieu,
} from "@/lib/geocodage";
import type { ResultatSaisieLieu } from "@/lib/lieu-joueur";
import type { ResultatRechercheClubs } from "@/lib/clubs";
import type { ResultatVilles } from "@/lib/communes-geo";
import type { SelectionInitialeClub } from "@/lib/creation-club-ux";

/** Sélecteur partagé inscription/profil. Aucune écriture pendant la saisie. */
export function ChoixLieu({
  rechercher,
  rechercherVilles,
  communes,
  onChange,
  onCodePostalModifie,
  resoudre,
  modeInitial = "club",
  clubInitial = "",
  domicileInitial = "",
  quandCreationFiche,
  selectionInitialeClub,
}: {
  rechercher: (q: string) => Promise<ResultatRechercheClubs>;
  rechercherVilles: (q: string) => Promise<ResultatVilles>;
  communes: CommuneTrouvee[];
  onChange: (saisie: SaisieLieu | null) => void;
  onCodePostalModifie?: () => void;
  resoudre: (saisie: SaisieCodePostal) => Promise<ResultatSaisieLieu>;
  modeInitial?: AncreGeo;
  clubInitial?: string;
  domicileInitial?: string;
  /** Moment de création de la fiche publique, transmis à ClubLieuChamps (issue #292). */
  quandCreationFiche?: string;
  /** Club enregistré : rouvre le formulaire pré-rempli (issue #295). */
  selectionInitialeClub?: SelectionInitialeClub;
}) {
  const [mode, setMode] = useState<AncreGeo>(modeInitial);
  const [club, setClub] = useState<SaisieLieu | null>(null);
  const [cp, setCp] = useState(domicileInitial);
  const [code, setCode] = useState("");
  const [locales, setLocales] = useState<CommuneTrouvee[]>([]);
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState("");
  const [commune, setCommune] = useState("");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const liste = locales.length ? locales : communes;
  useEffect(() => {
    let actif = true;
    if (mode !== "domicile" || cp.length !== 5) {
      setAttente(false);
      return;
    }
    setAttente(true);
    setErreur("");
    const timer = setTimeout(async () => {
      try {
        const r = await resoudre({
          ancre: "domicile",
          codePostal: cp,
          ...(code ? { codeCommune: code } : {}),
        });
        if (!actif) return;
        if (!r.ok) {
          setLocales(r.communes ?? []);
          setErreur(r.erreur);
        } else {
          setCommune(r.commune ?? "");
          setLocales([]);
          onChangeRef.current({
            ancre: "domicile",
            codePostal: cp,
            codeCommune: r.codeCommune,
          });
        }
      } catch {
        if (actif)
          setErreur("La recherche de commune est indisponible. Réessayez.");
      } finally {
        if (actif) setAttente(false);
      }
    }, 300);
    return () => {
      actif = false;
      clearTimeout(timer);
    };
  }, [cp, code, mode, resoudre]);
  const saisieCp = useValeurAutofill(cp, (suivant) => {
    setCp(suivant);
    setCode("");
    setLocales([]);
    setCommune("");
    setErreur("");
    onCodePostalModifie?.();
    onChange(
      suivant.length === 5 ? { ancre: "domicile", codePostal: suivant } : null,
    );
  });
  function changerMode(suivant: AncreGeo) {
    if (mode === suivant) return;
    setMode(suivant);
    onChange(
      suivant === "club"
        ? club
        : cp.length === 5
          ? {
              ancre: "domicile",
              codePostal: cp,
              ...(code ? { codeCommune: code } : {}),
            }
          : null,
    );
  }
  return (
    <div className="stack-col choix-lieu">
      <div
        className="pill-toggle"
        role="group"
        aria-label="Lieu de rattachement"
      >
        <button
          type="button"
          className={`pill ${mode === "club" ? "pill--primary" : "pill--outline"}`}
          aria-pressed={mode === "club"}
          onClick={() => changerMode("club")}
        >
          J’ai un club
        </button>
        <button
          type="button"
          className={`pill ${mode === "domicile" ? "pill--primary" : "pill--outline"}`}
          aria-pressed={mode === "domicile"}
          onClick={() => changerMode("domicile")}
        >
          Pas de club
        </button>
      </div>
      <fieldset
        className="lieu-groupe"
        hidden={mode !== "club"}
        disabled={mode !== "club"}
      >
        <ClubLieuChamps
          nomInitial={clubInitial}
          actif={mode === "club"}
          rechercher={rechercher}
          rechercherVilles={rechercherVilles}
          quandCreationFiche={quandCreationFiche}
          selectionInitiale={selectionInitialeClub}
          onChange={(s) => {
            setClub(s);
            if (mode === "club") onChange(s);
          }}
        />
      </fieldset>
      <fieldset
        className="lieu-groupe stack-col"
        hidden={mode !== "domicile"}
        disabled={mode !== "domicile"}
      >
        <p className="text-note">
          Saisissez le code postal pour trouver votre commune.
        </p>
        <label className="field">
          <span>Code postal du domicile</span>
          <input
            value={cp}
            {...saisieCp}
            required={mode === "domicile"}
            inputMode="numeric"
            autoComplete="postal-code"
            aria-label="Code postal du domicile"
          />
        </label>
        {attente && (
          <p className="text-note statut-chargement" role="status">
            <span className="spinner" aria-hidden="true" />
            Recherche…
          </p>
        )}
        {erreur && (
          <p className="field-error" role="alert">
            {erreur}
          </p>
        )}
        {liste.length > 1 && (
          <label className="field">
            <span>Commune</span>
            <select
              required
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setCommune("");
                onChange(
                  e.target.value
                    ? {
                        ancre: "domicile",
                        codePostal: cp,
                        codeCommune: e.target.value,
                      }
                    : null,
                );
              }}
            >
              <option value="">Choisir…</option>
              {liste.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.nom}
                </option>
              ))}
            </select>
          </label>
        )}
        {commune && (
          <p className="text-note" role="status">
            Commune : {commune}
          </p>
        )}
      </fieldset>
    </div>
  );
}
