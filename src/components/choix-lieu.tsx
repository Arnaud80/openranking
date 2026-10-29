"use client";

import { useEffect, useRef, useState } from "react";
import type { CommuneTrouvee, SaisieLieu } from "@/lib/geocodage";
import { saisieCodePostal, type AncreGeo, type ClubConnu } from "@/lib/geo";

type ResultatRecherche = { ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string };

/**
 * Saisie du club ou de la ville, sans enregistrement immédiat. Le parent
 * reçoit la saisie à chaque changement et l'envoie avec le reste du
 * formulaire. `communes` vient du serveur quand le code postal est ambigu.
 */
export function ChoixLieu({
  rechercher,
  communes,
  onChange,
  onCodePostalModifie,
}: {
  rechercher: (texte: string, codePostal: string) => Promise<ResultatRecherche>;
  communes: CommuneTrouvee[];
  onChange: (saisie: SaisieLieu | null) => void;
  /** Le parent oublie la liste de communes renvoyée pour l'ancien code postal. */
  onCodePostalModifie?: () => void;
}) {
  const [mode, setMode] = useState<AncreGeo>("club");
  const [saisieLibre, setSaisieLibre] = useState(false);
  const [requete, setRequete] = useState("");
  const [filtreCp, setFiltreCp] = useState("");
  const [resultats, setResultats] = useState<ClubConnu[]>([]);
  const [rechercheErreur, setRechercheErreur] = useState<string | null>(null);
  const [rechercheFaite, setRechercheFaite] = useState("");
  const [clubChoisi, setClubChoisi] = useState<ClubConnu | null>(null);
  const [nom, setNom] = useState("");
  const [cp, setCp] = useState("");
  const [codeCommune, setCodeCommune] = useState("");
  const requeteId = useRef(0);

  useEffect(() => {
    if (mode !== "club" || saisieLibre || clubChoisi) return;
    const texte = requete.trim();
    const cp = saisieCodePostal(filtreCp);
    if (texte.length < 2 || cp.length < 5) {
      setResultats([]);
      setRechercheErreur(null);
      setRechercheFaite("");
      return;
    }
    const id = ++requeteId.current;
    const timer = setTimeout(async () => {
      let result: ResultatRecherche;
      try {
        result = await rechercher(texte, cp);
      } catch {
        if (id !== requeteId.current) return;
        setResultats([]);
        setRechercheErreur("La recherche de clubs a échoué. Réessayez.");
        setRechercheFaite(texte);
        return;
      }
      if (id !== requeteId.current) return;
      if (!result.ok) {
        setResultats([]);
        setRechercheErreur(result.erreur);
        setRechercheFaite(texte);
        return;
      }
      setRechercheErreur(null);
      setResultats(result.clubs);
      setRechercheFaite(texte);
    }, 350);
    return () => clearTimeout(timer);
  }, [requete, filtreCp, mode, saisieLibre, clubChoisi, rechercher]);

  function choisirMode(suivant: AncreGeo) {
    setMode(suivant);
    setClubChoisi(null);
    setSaisieLibre(false);
    setCodeCommune("");
    setResultats([]);
    onCodePostalModifie?.();
    onChange(null);
  }

  function emettreLibre(prochainNom: string, prochainCp: string, prochainCode: string) {
    const nomNet = prochainNom.trim();
    const cpNet = prochainCp.trim();
    if (!nomNet || !cpNet) {
      onChange(null);
      return;
    }
    onChange({
      ancre: "club",
      nom: nomNet,
      codePostal: cpNet,
      ...(prochainCode ? { codeCommune: prochainCode } : {}),
    });
  }

  function emettreDomicile(prochainCp: string, prochainCode: string) {
    const cpNet = prochainCp.trim();
    if (!cpNet) {
      onChange(null);
      return;
    }
    onChange({
      ancre: "domicile",
      codePostal: cpNet,
      ...(prochainCode ? { codeCommune: prochainCode } : {}),
    });
  }

  return (
    <div className="stack-col">
      <div className="pill-toggle">
        <button
          type="button"
          className={`pill pill--sm ${mode === "club" ? "pill--primary" : "pill--outline"}`}
          onClick={() => choisirMode("club")}
        >
          Club de rattachement
        </button>
        <button
          type="button"
          className={`pill pill--sm ${mode === "domicile" ? "pill--primary" : "pill--outline"}`}
          onClick={() => choisirMode("domicile")}
        >
          Pas de club
        </button>
      </div>

      {mode === "club" && clubChoisi && (
        <div className="lieu-resume">
          <p className="text-note" style={{ marginTop: 0 }}>
            Club de rattachement
          </p>
          <p className="lieu-resume-nom">{clubChoisi.nom}</p>
          <p className="text-note">
            {clubChoisi.commune} ({clubChoisi.codePostal})
          </p>
          <button
            type="button"
            className="pill pill--outline pill--sm"
            onClick={() => {
              setClubChoisi(null);
              onChange(null);
            }}
          >
            Changer
          </button>
        </div>
      )}

      {mode === "club" && !clubChoisi && !saisieLibre && (
        <div className="stack-col">
          <div className="field-row">
            <label className="field">
              <span>Nom du club</span>
              <input
                value={requete}
                onChange={(e) => setRequete(e.target.value)}
                placeholder="Tennis club, ville…"
                aria-label="Rechercher un club"
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span>Code postal</span>
              <input
                value={filtreCp}
                onChange={(e) => setFiltreCp(saisieCodePostal(e.target.value))}
                required
                inputMode="numeric"
                aria-label="Code postal du club"
                autoComplete="postal-code"
              />
            </label>
          </div>
          <p className="text-note" style={{ marginTop: 0 }}>
            La liste reprend les clubs déjà indiqués par les joueurs.
          </p>
          {rechercheErreur && <p className="text-note">{rechercheErreur}</p>}
          {resultats.length > 0 && (
            <div className="player-pick-list">
              {resultats.map((club) => (
                <button
                  key={club.id}
                  type="button"
                  className="player-pick-row"
                  style={{ textAlign: "left", background: "transparent", border: 0, width: "100%" }}
                  onClick={() => {
                    setClubChoisi(club);
                    setResultats([]);
                    onChange({ ancre: "club", clubId: club.id });
                  }}
                >
                  <span className="player-pick-name">
                    {club.nom}
                    <span className="text-note">
                      {" "}
                      · {club.commune} ({club.codePostal})
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {rechercheFaite === requete.trim() &&
            requete.trim().length >= 2 &&
            saisieCodePostal(filtreCp).length === 5 &&
            resultats.length === 0 &&
            !rechercheErreur && (
            <p className="text-note">Aucun club enregistré sous ce nom.</p>
          )}
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              setSaisieLibre(true);
              setNom(requete);
              setCp(filtreCp);
              onChange(null);
            }}
          >
            Mon club n&apos;est pas dans la liste
          </button>
        </div>
      )}

      {mode === "club" && !clubChoisi && saisieLibre && (
        <div className="stack-col">
          <label className="field">
            <span>Nom du club</span>
            <input
              value={nom}
              onChange={(e) => {
                setNom(e.target.value);
                emettreLibre(e.target.value, cp, codeCommune);
              }}
              required
              maxLength={80}
              aria-label="Nom du club"
            />
          </label>
          <label className="field">
            <span>Code postal du club</span>
            <input
              value={cp}
              onChange={(e) => {
                setCp(e.target.value);
                setCodeCommune("");
                onCodePostalModifie?.();
                emettreLibre(nom, e.target.value, "");
              }}
              required
              inputMode="numeric"
              aria-label="Code postal du club"
              autoComplete="postal-code"
            />
          </label>
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  setCodeCommune(e.target.value);
                  emettreLibre(nom, cp, e.target.value);
                }}
                required
                aria-label="Commune du club"
              >
                <option value="">Choisir…</option>
                {communes.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nom}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              setSaisieLibre(false);
              setCodeCommune("");
              onChange(null);
            }}
          >
            Revenir à la recherche
          </button>
        </div>
      )}

      {mode === "domicile" && (
        <div className="stack-col">
          <p className="text-note" style={{ marginTop: 0 }}>
            Saisissez le code postal pour trouver votre commune.
          </p>
          <label className="field">
            <span>Code postal du domicile</span>
            <input
              value={cp}
              onChange={(e) => {
                setCp(e.target.value);
                setCodeCommune("");
                onCodePostalModifie?.();
                emettreDomicile(e.target.value, "");
              }}
              required
              inputMode="numeric"
              aria-label="Code postal du domicile"
              autoComplete="postal-code"
            />
          </label>
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  setCodeCommune(e.target.value);
                  emettreDomicile(cp, e.target.value);
                }}
                required
                aria-label="Commune du domicile"
              >
                <option value="">Choisir…</option>
                {communes.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nom}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
