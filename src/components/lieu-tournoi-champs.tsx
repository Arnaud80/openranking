"use client";

import { useEffect, useRef, useState } from "react";
import { saisieCodePostal, type ClubConnu } from "@/lib/geo";
import { useValeurAutofill } from "./code-postal-autofill";
import { EncartFichePublique } from "./encart-fiche-publique";
import {
  aucunClubTrouve,
  libelleCreationFiche,
  messageAucunClub,
  phraseFichePubliqueAVenir,
  LIEN_CLUB_ABSENT,
} from "@/lib/creation-club-ux";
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
  rechercher: (texte: string) => Promise<ResultatRecherche>;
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
  const resolutionId = useRef(0);
  const resolutionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      let result: ResultatRecherche;
      try {
        result = await rechercher(texte);
      } catch {
        if (id !== requeteId.current) return;
        setRechercheEnCours(false);
        setResultats([]);
        setRechercheErreur("La recherche de clubs a échoué. Réessayez.");
        return;
      }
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
  }, [requete, mode, saisieLibre, rechercher, value]);

  useEffect(() => {
    return () => {
      if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    };
  }, []);

  function annulerResolution() {
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    resolutionTimer.current = null;
    resolutionId.current += 1;
    setEnCours(false);
  }

  async function confirmer(
    ancre: "club" | "commune",
    valeurs: { nom: string; codePostal: string; codeCommune: string },
    id: number
  ) {
    if (id !== resolutionId.current) return;
    setEnCours(true);
    setErreur(null);
    const result = await verifier({
      ancre,
      nom: valeurs.nom,
      codePostal: valeurs.codePostal,
      codeCommune: valeurs.codeCommune,
    });
    if (id !== resolutionId.current) return;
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

  function programmer(
    ancre: "club" | "commune",
    valeurs: { nom: string; codePostal: string; codeCommune: string }
  ) {
    const cpNet = saisieCodePostal(valeurs.codePostal);
    if (cpNet.length < 5) return;
    if (ancre === "club" && !valeurs.nom.trim()) return;
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    const id = ++resolutionId.current;
    setEnCours(true);
    setErreur(null);
    const pret = { ...valeurs, nom: valeurs.nom.trim(), codePostal: cpNet };
    resolutionTimer.current = setTimeout(() => {
      void confirmer(ancre, pret, id);
    }, 300);
  }

  const saisieCp = useValeurAutofill(cp, (suivant) => {
    setCp(suivant);
    setCommunes([]);
    setCodeCommune("");
    if (suivant.length < 5) {
      annulerResolution();
      return;
    }
    if (mode === "commune") programmer("commune", { nom: "", codePostal: suivant, codeCommune: "" });
    else programmer("club", { nom, codePostal: suivant, codeCommune: "" });
  });

  // Issue #292 (A) : « aucun résultat » = recherche courante résolue, sans
  // erreur ni attente, qui ne retourne aucun club.
  const aucun = aucunClubTrouve(
    rechercheEnCours || rechercheErreur
      ? null
      : { requete: requete.trim(), ok: true, nombre: resultats.length },
    requete,
  );

  /** Ouvre la saisie libre en pré-remplissant le nom depuis la recherche. */
  function ouvrirSaisieLibre() {
    setNom((n) => n || requete.trim());
    setSaisieLibre(true);
  }

  if (value) {
    const principal = value.ancre === "club" ? value.nom : value.commune;
    const detail =
      value.ancre === "club" ? `${value.commune}${value.codePostal ? ` (${value.codePostal})` : ""}` : `Code postal ${value.codePostal}`;
    // Saisie libre (pas de clubId) : la fiche publique sera créée à la création
    // du tournoi — on l'annonce honnêtement dans le résumé (issue #292, D).
    const ficheAVenir = value.ancre === "club" && !("clubId" in value);
    return (
      <div className="lieu-resume">
        <span>{value.ancre === "club" ? "Club de rattachement" : "Ville de rattachement"}</span>
        <p className="lieu-resume-nom">{principal}</p>
        <p className="text-note">{detail}</p>
        <p className="text-note">{PHRASE_LIEU_MATCHS_TOURNOI}</p>
        {ficheAVenir && (
          <p className="text-note">{phraseFichePubliqueAVenir("à la création du tournoi")}</p>
        )}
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
              annulerResolution();
              setMode("club");
              setCommunes([]);
              setCodeCommune("");
              setErreur(null);
            }}
          >
            Club
          </button>
          <button
            type="button"
            className={`pill pill--sm ${mode === "commune" ? "pill--primary" : "pill--outline"}`}
            onClick={() => {
              annulerResolution();
              setMode("commune");
              setSaisieLibre(false);
              setCommunes([]);
              setCodeCommune("");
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
                      · {club.commune}{club.codePostal ? ` (${club.codePostal})` : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {/* Issue #292 (A) : bouton primaire uniquement sur recherche
              infructueuse ; sinon le lien discret reste disponible. */}
          {aucun && (
            <p className="text-note" role="status">
              {messageAucunClub(requete)}
            </p>
          )}
          {aucun ? (
            <button
              type="button"
              className="pill pill--primary lieu-ajout"
              onClick={ouvrirSaisieLibre}
            >
              {libelleCreationFiche(requete)}
            </button>
          ) : (
            <button
              type="button"
              className="btn-link lieu-ajout"
              onClick={ouvrirSaisieLibre}
            >
              {LIEN_CLUB_ABSENT}
            </button>
          )}
        </div>
      )}

      {mode === "club" && saisieLibre && (
        <div className="stack-col">
          <label className="field">
            <span>Nom du club</span>
            <input
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              onBlur={(e) => programmer("club", { nom: e.currentTarget.value, codePostal: cp, codeCommune })}
              maxLength={80}
              aria-label="Nom du club du tournoi"
            />
          </label>
          <label className="field">
            <span>Code postal du club</span>
            <input
              value={cp}
              {...saisieCp}
              inputMode="numeric"
              aria-label="Code postal du club du tournoi"
              autoComplete="postal-code"
            />
          </label>
          {enCours && <RechercheCodePostal />}
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  if (code) programmer("club", { nom, codePostal: cp, codeCommune: code });
                }}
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
          <EncartFichePublique quand="à la création du tournoi" />
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              annulerResolution();
              setSaisieLibre(false);
            }}
          >
            Revenir à la recherche
          </button>
        </div>
      )}

      {mode === "commune" && (
        <div className="stack-col">
          <label className="field">
            <span>Code postal de la ville</span>
            <input
              value={cp}
              {...saisieCp}
              inputMode="numeric"
              aria-label="Code postal de la ville du tournoi"
              autoComplete="postal-code"
            />
          </label>
          {enCours && <RechercheCodePostal />}
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  if (code) programmer("commune", { nom: "", codePostal: cp, codeCommune: code });
                }}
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
        </div>
      )}
      {erreur && <p className="text-note">{erreur}</p>}
    </div>
  );
}

function RechercheCodePostal() {
  return (
    <p className="text-note statut-chargement" role="status">
      <span className="spinner" aria-hidden="true" />
      Recherche…
    </p>
  );
}
