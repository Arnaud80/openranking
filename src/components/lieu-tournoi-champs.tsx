"use client";

import { useEffect, useRef, useState } from "react";
import type { ClubConnu } from "@/lib/geo";
import {
  PHRASE_LIEU_MATCHS_TOURNOI,
  type LieuTournoiChoisi,
} from "@/lib/lieu-tournoi";

type Commune = { code: string; nom: string };

type ResultatVerification =
  | {
      ok: true;
      lieu: {
        ancre: "club" | "commune";
        nom: string | null;
        commune: string;
        codePostal: string;
        codeCommune: string;
      };
    }
  | { ok: false; erreur: string; communes?: Commune[] };

type ResultatRecherche = { ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string };

/**
 * Club ou ville de rattachement, saisi à la création d'un tournoi.
 * Une fois choisi, les champs se replient : « Modifier » les rouvre.
 */
export function LieuTournoiChamps({
  value,
  onChange,
  rechercher,
  verifier,
  manquant = false,
}: {
  value: LieuTournoiChoisi | null;
  onChange: (lieu: LieuTournoiChoisi | null) => void;
  /** Vrai après un « Suivant » alors que le lieu n'est pas encore choisi. */
  manquant?: boolean;
  rechercher: (texte: string, codePostal: string) => Promise<ResultatRecherche>;
  verifier: (saisie: {
    ancre: "club" | "commune";
    nom: string;
    codePostal: string;
    codeCommune: string;
  }) => Promise<ResultatVerification>;
}) {
  const [mode, setMode] = useState<"club" | "commune">(value?.ancre ?? "club");
  const [saisieLibre, setSaisieLibre] = useState(false);
  const [requete, setRequete] = useState("");
  const [filtreCp, setFiltreCp] = useState("");
  const [resultats, setResultats] = useState<ClubConnu[]>([]);
  const [rechercheErreur, setRechercheErreur] = useState<string | null>(null);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  const [nom, setNom] = useState("");
  const [cp, setCp] = useState("");
  const [communes, setCommunes] = useState<Commune[]>([]);
  const [codeCommune, setCodeCommune] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const requeteId = useRef(0);

  useEffect(() => {
    if (value || mode !== "club" || saisieLibre) {
      setRechercheEnCours(false);
      return;
    }
    const texte = requete.trim();
    if (texte.length < 2) {
      setResultats([]);
      setRechercheErreur(null);
      setRechercheEnCours(false);
      return;
    }
    const id = ++requeteId.current;
    setRechercheEnCours(true);
    const timer = setTimeout(async () => {
      const result = await rechercher(texte, filtreCp);
      if (id !== requeteId.current) return;
      setRechercheEnCours(false);
      if (!result.ok) {
        setResultats([]);
        setRechercheErreur(result.erreur);
        return;
      }
      setRechercheErreur(null);
      setResultats(result.clubs);
    }, 350);
    return () => clearTimeout(timer);
  }, [requete, filtreCp, mode, saisieLibre, rechercher, value]);

  async function confirmer(ancre: "club" | "commune") {
    setEnCours(true);
    setErreur(null);
    const result = await verifier({
      ancre,
      nom,
      codePostal: cp,
      codeCommune,
    });
    setEnCours(false);
    if (!result.ok) {
      setCommunes(result.communes ?? []);
      setErreur(result.erreur);
      return;
    }
    if (result.lieu.ancre === "club") {
      if (!result.lieu.nom) {
        setErreur("Indiquez le nom du club.");
        return;
      }
      onChange({
        ancre: "club",
        nom: result.lieu.nom,
        codePostal: result.lieu.codePostal,
        codeCommune: result.lieu.codeCommune,
        commune: result.lieu.commune,
      });
      return;
    }
    onChange({
      ancre: "commune",
      codePostal: result.lieu.codePostal,
      codeCommune: result.lieu.codeCommune,
      commune: result.lieu.commune,
    });
  }

  if (value) {
    const principal = value.ancre === "club" ? value.nom : value.commune;
    const detail =
      value.ancre === "club" ? `${value.commune} (${value.codePostal})` : `Code postal ${value.codePostal}`;
    return (
      <div className="lieu-resume">
        <span>{value.ancre === "club" ? "Club de rattachement" : "Ville de rattachement"}</span>
        <p className="lieu-resume-nom">{principal}</p>
        <p className="text-note">{detail}</p>
        <p className="text-note">{PHRASE_LIEU_MATCHS_TOURNOI}</p>
        <button type="button" className="pill pill--outline pill--sm" onClick={() => onChange(null)}>
          Modifier
        </button>
      </div>
    );
  }

  return (
    <div className="stack-col">
      <div className={`field${manquant ? " field--manquant" : ""}`}>
        <span>
          Lieu de rattachement <span className="text-note">obligatoire</span>
        </span>
        <div className="pill-toggle">
          <button
            type="button"
            className={`pill pill--sm ${mode === "club" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setMode("club");
              setCommunes([]);
              setErreur(null);
            }}
          >
            Club
          </button>
          <button
            type="button"
            className={`pill pill--sm ${mode === "commune" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              setMode("commune");
              setSaisieLibre(false);
              setCommunes([]);
              setErreur(null);
            }}
          >
            Ville
          </button>
        </div>
        <p className="text-note">{PHRASE_LIEU_MATCHS_TOURNOI}</p>
      </div>

      {mode === "club" && !saisieLibre && (
        <div className="stack-col">
          <div className="field-row">
            <label className="field">
              <span>Nom du club</span>
              <input
                value={requete}
                onChange={(e) => setRequete(e.target.value)}
                placeholder="Tennis club, ville…"
                aria-label="Rechercher un club pour le tournoi"
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span>Code postal</span>
              <input
                value={filtreCp}
                onChange={(e) => setFiltreCp(e.target.value)}
                placeholder="facultatif"
                inputMode="numeric"
                aria-label="Filtrer les clubs du tournoi par code postal"
                autoComplete="off"
              />
            </label>
          </div>
          <p className="text-note" style={{ marginTop: 0 }}>
            La liste reprend les clubs déjà indiqués par les joueurs.
          </p>
          {rechercheEnCours && (
            <p className="text-note statut-chargement" role="status">
              <span className="spinner" aria-hidden="true" />
              Recherche…
            </p>
          )}
          {rechercheErreur && <p className="text-note">{rechercheErreur}</p>}
          {resultats.length > 0 && (
            <div className="player-pick-list">
              {resultats.map((club) => (
                <button
                  key={club.id}
                  type="button"
                  className="player-pick-row"
                  style={{ textAlign: "left", background: "transparent", border: 0, width: "100%" }}
                  onClick={() =>
                    onChange({
                      ancre: "club",
                      clubId: club.id,
                      nom: club.nom,
                      commune: club.commune,
                      codePostal: club.codePostal,
                    })
                  }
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
          {requete.trim().length >= 2 && resultats.length === 0 && !rechercheErreur && !rechercheEnCours && (
            <p className="text-note">Aucun club enregistré sous ce nom.</p>
          )}
          <button type="button" className="btn-link" onClick={() => setSaisieLibre(true)}>
            Mon club n&apos;est pas dans la liste
          </button>
        </div>
      )}

      {mode === "club" && saisieLibre && (
        <div className="stack-col">
          <label className="field">
            <span>Nom du club</span>
            <input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} aria-label="Nom du club du tournoi" />
          </label>
          <label className="field">
            <span>Code postal du club</span>
            <input
              value={cp}
              onChange={(e) => {
                setCp(e.target.value);
                setCommunes([]);
                setCodeCommune("");
              }}
              inputMode="numeric"
              aria-label="Code postal du club du tournoi"
              autoComplete="postal-code"
            />
          </label>
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => setCodeCommune(e.target.value)}
                required
                aria-label="Commune du club du tournoi"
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
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <button
              type="button"
              className="pill pill--primary pill--sm"
              disabled={enCours}
              onClick={() => void confirmer("club")}
            >
              Utiliser ce club
            </button>
            <button type="button" className="btn-link" onClick={() => setSaisieLibre(false)}>
              Revenir à la recherche
            </button>
          </div>
        </div>
      )}

      {mode === "commune" && (
        <div className="stack-col">
          <label className="field">
            <span>Code postal de la ville</span>
            <input
              value={cp}
              onChange={(e) => {
                setCp(e.target.value);
                setCommunes([]);
                setCodeCommune("");
              }}
              inputMode="numeric"
              aria-label="Code postal de la ville du tournoi"
              autoComplete="postal-code"
            />
          </label>
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => setCodeCommune(e.target.value)}
                required
                aria-label="Commune du tournoi"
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
            className="pill pill--primary pill--sm"
            disabled={enCours}
            onClick={() => void confirmer("commune")}
          >
            Utiliser cette ville
          </button>
        </div>
      )}
      {erreur && <p className="text-note">{erreur}</p>}
    </div>
  );
}
