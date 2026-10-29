"use client";

import { useEffect, useRef, useState } from "react";
import type { CommuneTrouvee, SaisieCodePostal, SaisieLieu } from "@/lib/geocodage";
import { saisieCodePostal, type AncreGeo, type ClubConnu } from "@/lib/geo";
import type { ResultatSaisieLieu } from "@/lib/lieu-joueur";
import { useValeurAutofill } from "./code-postal-autofill";

type ResultatRecherche = { ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string };

/**
 * Saisie du club ou de la ville, sans enregistrement immédiat. Le parent
 * reçoit la saisie à chaque changement et l'envoie avec le reste du
 * formulaire. La commune est cherchée dès 5 chiffres, comme sur le profil.
 * `communes` reste le repli si la résolution n'a lieu qu'à l'envoi.
 */
export function ChoixLieu({
  rechercher,
  communes,
  onChange,
  onCodePostalModifie,
  resoudre,
}: {
  rechercher: (texte: string) => Promise<ResultatRecherche>;
  communes: CommuneTrouvee[];
  onChange: (saisie: SaisieLieu | null) => void;
  /** Le parent oublie la liste de communes renvoyée pour l'ancien code postal. */
  onCodePostalModifie?: () => void;
  resoudre: (saisie: SaisieCodePostal) => Promise<ResultatSaisieLieu>;
}) {
  const [mode, setMode] = useState<AncreGeo>("club");
  const [saisieLibre, setSaisieLibre] = useState(false);
  const [requete, setRequete] = useState("");
  const [resultats, setResultats] = useState<ClubConnu[]>([]);
  const [rechercheErreur, setRechercheErreur] = useState<string | null>(null);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  const [rechercheFaite, setRechercheFaite] = useState("");
  const [clubChoisi, setClubChoisi] = useState<ClubConnu | null>(null);
  const [nom, setNom] = useState("");
  const [cp, setCp] = useState("");
  const [codeCommune, setCodeCommune] = useState("");
  const [resolutionEnCours, setResolutionEnCours] = useState(false);
  const [communesLocales, setCommunesLocales] = useState<CommuneTrouvee[]>([]);
  const [communeTrouvee, setCommuneTrouvee] = useState<string | null>(null);
  const [resolutionErreur, setResolutionErreur] = useState<string | null>(null);
  const requeteId = useRef(0);
  const resolutionId = useRef(0);
  const resolutionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const communesAffichees = communesLocales.length > 0 ? communesLocales : communes;

  useEffect(() => {
    if (mode !== "club" || saisieLibre || clubChoisi) {
      setRechercheEnCours(false);
      return;
    }
    const texte = requete.trim();
    if (texte.length < 2) {
      setResultats([]);
      setRechercheErreur(null);
      setRechercheFaite("");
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
        setRechercheFaite(texte);
        return;
      }
      if (id !== requeteId.current) return;
      setRechercheEnCours(false);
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
  }, [requete, mode, saisieLibre, clubChoisi, rechercher]);

  useEffect(
    () => () => {
      if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    },
    [],
  );

  function annulerResolution() {
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    resolutionTimer.current = null;
    resolutionId.current += 1;
    setResolutionEnCours(false);
  }

  function oubliResolution() {
    annulerResolution();
    setCommunesLocales([]);
    setCommuneTrouvee(null);
    setResolutionErreur(null);
  }

  function programmerResolution(saisie: SaisieCodePostal) {
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    const id = ++resolutionId.current;
    setResolutionEnCours(true);
    setResolutionErreur(null);
    setCommuneTrouvee(null);
    resolutionTimer.current = setTimeout(() => {
      void (async () => {
        const result = await resoudre(saisie);
        if (id !== resolutionId.current) return;
        setResolutionEnCours(false);
        if (!result.ok) {
          setCommunesLocales(result.communes ?? []);
          setResolutionErreur(result.erreur);
          return;
        }
        setCommunesLocales([]);
        setResolutionErreur(null);
        setCommuneTrouvee(result.commune ?? null);
        if (!result.codeCommune) return;
        setCodeCommune(result.codeCommune);
        if (saisie.ancre === "domicile") emettreDomicile(saisie.codePostal, result.codeCommune);
        else emettreLibre(saisie.nom, saisie.codePostal, result.codeCommune);
      })();
    }, 300);
  }

  function choisirMode(suivant: AncreGeo) {
    if (suivant === mode) return;
    setMode(suivant);
    setClubChoisi(null);
    setSaisieLibre(false);
    setNom("");
    setCp("");
    setCodeCommune("");
    setResultats([]);
    oubliResolution();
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

  const saisieCp = useValeurAutofill(cp, (suivant) => {
    setCp(suivant);
    setCodeCommune("");
    setCommunesLocales([]);
    setCommuneTrouvee(null);
    setResolutionErreur(null);
    onCodePostalModifie?.();
    if (suivant.length < 5) {
      annulerResolution();
      if (mode === "domicile") emettreDomicile(suivant, "");
      else emettreLibre(nom, suivant, "");
      return;
    }
    if (mode === "domicile") {
      emettreDomicile(suivant, "");
      programmerResolution({ ancre: "domicile", codePostal: suivant });
      return;
    }
    emettreLibre(nom, suivant, "");
    if (nom.trim()) programmerResolution({ ancre: "club", nom: nom.trim(), codePostal: suivant });
    else annulerResolution();
  });

  const statutResolution = (
    <>
      {resolutionEnCours && (
        <p className="text-note statut-chargement" role="status">
          <span className="spinner" aria-hidden="true" />
          Recherche…
        </p>
      )}
      {resolutionErreur && <p className="text-note">{resolutionErreur}</p>}
      {communeTrouvee && communesAffichees.length < 2 && (
        <p className="text-note">Commune : {communeTrouvee}</p>
      )}
    </>
  );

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
            resultats.length === 0 &&
            !rechercheErreur &&
            !rechercheEnCours && (
            <p className="text-note">Aucun club enregistré sous ce nom.</p>
          )}
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              setSaisieLibre(true);
              setNom(requete);
              setCp("");
              oubliResolution();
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
              onBlur={(e) => {
                const cpNet = saisieCodePostal(cp);
                const nomNet = e.currentTarget.value.trim();
                if (cpNet.length < 5 || !nomNet) return;
                programmerResolution({
                  ancre: "club",
                  nom: nomNet,
                  codePostal: cpNet,
                  ...(codeCommune ? { codeCommune } : {}),
                });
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
              {...saisieCp}
              required
              inputMode="numeric"
              aria-label="Code postal du club"
              autoComplete="postal-code"
            />
          </label>
          {statutResolution}
          {communesAffichees.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  emettreLibre(nom, cp, code);
                  const cpNet = saisieCodePostal(cp);
                  if (code && cpNet.length === 5 && nom.trim()) {
                    programmerResolution({
                      ancre: "club",
                      nom: nom.trim(),
                      codePostal: cpNet,
                      codeCommune: code,
                    });
                  }
                }}
                required
                aria-label="Commune du club"
              >
                <option value="">Choisir…</option>
                {communesAffichees.map((c) => (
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
              oubliResolution();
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
              {...saisieCp}
              required
              inputMode="numeric"
              aria-label="Code postal du domicile"
              autoComplete="postal-code"
            />
          </label>
          {statutResolution}
          {communesAffichees.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  emettreDomicile(cp, code);
                  const cpNet = saisieCodePostal(cp);
                  if (code && cpNet.length === 5) {
                    programmerResolution({ ancre: "domicile", codePostal: cpNet, codeCommune: code });
                  }
                }}
                required
                aria-label="Commune du domicile"
              >
                <option value="">Choisir…</option>
                {communesAffichees.map((c) => (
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
