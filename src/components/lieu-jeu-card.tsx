"use client";

import { useEffect, useRef, useState } from "react";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";
import { useValeurAutofill } from "./code-postal-autofill";
import { saisieCodePostal, type AncreGeo, type ClubConnu } from "@/lib/geo";
import type { CommuneTrouvee, SaisieLieu } from "@/lib/geocodage";

export type LieuAffiche = {
  ancre: AncreGeo;
  club: string | null;
  codePostal: string;
  commune: string;
};

type ResultatEnregistrement =
  | { ok: true; lieu: LieuAffiche | null }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

type ResultatRecherche = { ok: true; clubs: ClubConnu[] } | { ok: false; erreur: string };

/**
 * Carte « Lieu de jeu » de /profile. Un club déjà enregistré part au clic.
 * Un code postal (club saisi à la main, ou domicile) est résolu dès 5 chiffres,
 * avec l'anneau « Recherche… ». Le serveur recalcule les coordonnées.
 */
export function LieuJeuCard({
  initial,
  enregistrer,
  rechercher,
}: {
  initial: LieuAffiche | null;
  enregistrer: (saisie: SaisieLieu) => Promise<ResultatEnregistrement>;
  rechercher: (texte: string) => Promise<ResultatRecherche>;
}) {
  const { status, message, run, apaiser } = useSectionStatus();
  const [enregistre, setEnregistre] = useState(initial);
  const [edition, setEdition] = useState(initial == null);
  const [mode, setMode] = useState<AncreGeo>(initial?.ancre ?? "club");
  const [saisieLibre, setSaisieLibre] = useState(false);
  const [requete, setRequete] = useState("");
  const [resultats, setResultats] = useState<ClubConnu[]>([]);
  const [rechercheErreur, setRechercheErreur] = useState<string | null>(null);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  const [rechercheFaite, setRechercheFaite] = useState("");
  const [precisionCommune, setPrecisionCommune] = useState<string | null>(null);
  const [nom, setNom] = useState(initial?.ancre === "club" ? (initial.club ?? "") : "");
  const [cp, setCp] = useState(initial?.codePostal ?? "");
  const [communes, setCommunes] = useState<CommuneTrouvee[]>([]);
  const [codeCommune, setCodeCommune] = useState("");
  const [resolutionEnCours, setResolutionEnCours] = useState(false);
  const requeteId = useRef(0);
  const resolutionId = useRef(0);
  const resolutionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (mode !== "club" || saisieLibre) {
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
  }, [requete, mode, saisieLibre, rechercher]);

  useEffect(() => {
    return () => {
      if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    };
  }, []);

  async function sauver(saisie: SaisieLieu, id?: number) {
    const result = (await run(() => enregistrer(saisie) as Promise<SaveResult>)) as ResultatEnregistrement;
    if (id != null && id !== resolutionId.current) return;
    if (result.ok) {
      setEnregistre(result.lieu);
      setEdition(result.lieu == null);
      setCommunes([]);
      setCodeCommune("");
      setPrecisionCommune(null);
      setResultats([]);
      setRequete("");
      setSaisieLibre(false);
      return;
    }
    const liste = result.communes ?? [];
    setCommunes(liste);
    const demandeUnChoix =
      liste.length > 1 && !("codeCommune" in saisie && saisie.codeCommune);
    if (demandeUnChoix) {
      setPrecisionCommune(result.erreur);
      apaiser();
      return;
    }
    setPrecisionCommune(null);
  }

  function annulerResolution() {
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    resolutionTimer.current = null;
    resolutionId.current += 1;
    setResolutionEnCours(false);
  }

  function changerMode(suivant: AncreGeo) {
    if (suivant === mode) return;
    annulerResolution();
    setMode(suivant);
    setCommunes([]);
    setCodeCommune("");
    setCp("");
    setPrecisionCommune(null);
    if (suivant === "domicile") setSaisieLibre(false);
  }

  function programmerResolution(saisie: SaisieLieu) {
    if (resolutionTimer.current) clearTimeout(resolutionTimer.current);
    const id = ++resolutionId.current;
    setResolutionEnCours(true);
    setPrecisionCommune(null);
    resolutionTimer.current = setTimeout(() => {
      void (async () => {
        if (id !== resolutionId.current) return;
        await sauver(saisie, id);
        if (id === resolutionId.current) setResolutionEnCours(false);
      })();
    }, 300);
  }

  function resolutionClub(nomClub: string, codePostal: string, commune: string) {
    const nomNet = nomClub.trim();
    const cpNet = saisieCodePostal(codePostal);
    if (!nomNet || cpNet.length < 5) return;
    programmerResolution({
      ancre: "club",
      nom: nomNet,
      codePostal: cpNet,
      ...(commune ? { codeCommune: commune } : {}),
    });
  }

  function resolutionDomicile(codePostal: string, commune: string) {
    const cpNet = saisieCodePostal(codePostal);
    if (cpNet.length < 5) return;
    programmerResolution({
      ancre: "domicile",
      codePostal: cpNet,
      ...(commune ? { codeCommune: commune } : {}),
    });
  }

  const saisieCp = useValeurAutofill(cp, (suivant) => {
    setCp(suivant);
    setCommunes([]);
    setCodeCommune("");
    setPrecisionCommune(null);
    if (suivant.length < 5) {
      annulerResolution();
      return;
    }
    if (mode === "domicile") resolutionDomicile(suivant, "");
    else resolutionClub(nom, suivant, "");
  });

  const resumeVisible = Boolean(enregistre) && !edition;

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Lieu de jeu</h2>
        <SectionStatusBadge status={status} />
      </div>
      <p className="text-note" style={{ margin: "8px 0 16px" }}>
        Sert à afficher une distance approximative, à vol d&apos;oiseau, et à chercher des joueurs
        autour de vous. Le club ou la ville est nécessaire pour défier, déclarer un match ou
        rejoindre un tournoi.
      </p>
      {resumeVisible && enregistre && (
        <div className="lieu-resume">
          <p className="text-note" style={{ marginTop: 0 }}>
            {enregistre.ancre === "club" ? "Club de rattachement" : "Ville de rattachement"}
          </p>
          <p className="lieu-resume-nom">
            {enregistre.ancre === "club" ? enregistre.club : enregistre.commune}
          </p>
          <p className="text-note">
            {enregistre.ancre === "club"
              ? `${enregistre.commune} (${enregistre.codePostal})`
              : `Code postal ${enregistre.codePostal} · visible seulement par vous`}
          </p>
          <button type="button" className="pill pill--outline pill--sm" onClick={() => setEdition(true)}>
            Modifier
          </button>
        </div>
      )}
      {!resumeVisible && (
      <div className="stack-col">
      <div className="pill-toggle" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`pill pill--sm ${mode === "club" ? "pill--primary" : "pill--outline"}`}
          onClick={() => changerMode("club")}
        >
          Club de rattachement
        </button>
        <button
          type="button"
          className={`pill pill--sm ${mode === "domicile" ? "pill--primary" : "pill--outline"}`}
          onClick={() => changerMode("domicile")}
        >
          Pas de club
        </button>
      </div>

      {mode === "club" && !saisieLibre && (
        <div className="stack-col" style={{ maxWidth: 480 }}>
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
          {rechercheEnCours && <RechercheCodePostal />}
          {rechercheErreur && <p className="text-note">{rechercheErreur}</p>}
          {resultats.length > 0 && (
            <div className="player-pick-list">
              {resultats.map((club) => (
                <button
                  key={club.id}
                  type="button"
                  className="player-pick-row"
                  style={{ textAlign: "left", background: "transparent", border: 0, width: "100%" }}
                  onClick={() => sauver({ ancre: "club", clubId: club.id })}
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
            !rechercheEnCours &&
            status !== "saving" && (
            <p className="text-note">Aucun club enregistré sous ce nom.</p>
          )}
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              annulerResolution();
              setNom(requete);
              setCp("");
              setCommunes([]);
              setCodeCommune("");
              setPrecisionCommune(null);
              setSaisieLibre(true);
            }}
          >
            Mon club n&apos;est pas dans la liste
          </button>
        </div>
      )}

      {mode === "club" && saisieLibre && (
        <form
          className="stack-col"
          style={{ maxWidth: 480 }}
          onSubmit={(e) => {
            e.preventDefault();
            resolutionClub(nom, cp, codeCommune);
          }}
        >
          <label className="field">
            <span>Nom du club</span>
            <input
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              onBlur={(e) => resolutionClub(e.currentTarget.value, cp, codeCommune)}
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
          {resolutionEnCours && <RechercheCodePostal />}
          {precisionCommune && <p className="text-note">{precisionCommune}</p>}
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  if (code) resolutionClub(nom, cp, code);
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
              annulerResolution();
              setSaisieLibre(false);
            }}
          >
            Revenir à la recherche
          </button>
        </form>
      )}

      {mode === "domicile" && (
        <form
          className="stack-col"
          style={{ maxWidth: 420 }}
          onSubmit={(e) => {
            e.preventDefault();
            resolutionDomicile(cp, codeCommune);
          }}
        >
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
          {resolutionEnCours && <RechercheCodePostal />}
          {precisionCommune && <p className="text-note">{precisionCommune}</p>}
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select
                value={codeCommune}
                onChange={(e) => {
                  const code = e.target.value;
                  setCodeCommune(code);
                  if (code) resolutionDomicile(cp, code);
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
        </form>
      )}

      {enregistre && edition && (
        <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 4 }}>
          <button type="button" className="btn-link" onClick={() => setEdition(false)}>
            Annuler
          </button>
        </div>
      )}
      </div>
      )}
      <SectionStatusError status={status} message={message} />
    </>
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
