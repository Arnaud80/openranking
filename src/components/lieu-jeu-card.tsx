"use client";

import { useEffect, useRef, useState } from "react";
import { SectionStatusBadge, SectionStatusError, useSectionStatus, type SaveResult } from "./profile-status";
import type { AncreGeo, ClubConnu } from "@/lib/geo";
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
 * Carte « Lieu de jeu » de /profile. Le bloc part en une fois : un club déjà
 * enregistré par un joueur, un nom + code postal qui rejoint ce catalogue,
 * ou seulement le code postal du domicile. Le serveur recalcule les coordonnées.
 */
export function LieuJeuCard({
  initial,
  enregistrer,
  rechercher,
}: {
  initial: LieuAffiche | null;
  enregistrer: (saisie: SaisieLieu) => Promise<ResultatEnregistrement>;
  rechercher: (texte: string, codePostal: string) => Promise<ResultatRecherche>;
}) {
  const { status, message, run } = useSectionStatus();
  const [enregistre, setEnregistre] = useState(initial);
  const [edition, setEdition] = useState(initial == null);
  const [mode, setMode] = useState<AncreGeo>(initial?.ancre ?? "club");
  const [saisieLibre, setSaisieLibre] = useState(false);
  const [requete, setRequete] = useState("");
  const [filtreCp, setFiltreCp] = useState("");
  const [resultats, setResultats] = useState<ClubConnu[]>([]);
  const [rechercheErreur, setRechercheErreur] = useState<string | null>(null);
  const [nom, setNom] = useState(initial?.ancre === "club" ? (initial.club ?? "") : "");
  const [cp, setCp] = useState(initial?.codePostal ?? "");
  const [communes, setCommunes] = useState<CommuneTrouvee[]>([]);
  const [codeCommune, setCodeCommune] = useState("");
  const requeteId = useRef(0);

  useEffect(() => {
    if (mode !== "club" || saisieLibre) return;
    const texte = requete.trim();
    if (texte.length < 2) {
      setResultats([]);
      setRechercheErreur(null);
      return;
    }
    const id = ++requeteId.current;
    const timer = setTimeout(async () => {
      const result = await rechercher(texte, filtreCp);
      if (id !== requeteId.current) return;
      if (!result.ok) {
        setResultats([]);
        setRechercheErreur(result.erreur);
        return;
      }
      setRechercheErreur(null);
      setResultats(result.clubs);
    }, 350);
    return () => clearTimeout(timer);
  }, [requete, filtreCp, mode, saisieLibre, rechercher]);

  async function sauver(saisie: SaisieLieu) {
    const result = (await run(() => enregistrer(saisie) as Promise<SaveResult>)) as ResultatEnregistrement;
    if (result.ok) {
      setEnregistre(result.lieu);
      setEdition(result.lieu == null);
      setCommunes([]);
      setCodeCommune("");
      setResultats([]);
      setRequete("");
      setSaisieLibre(false);
      return;
    }
    setCommunes(result.communes ?? []);
  }

  const resumeVisible = Boolean(enregistre) && !edition;

  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Lieu de jeu</h2>
        <SectionStatusBadge status={status} />
      </div>
      <p className="text-note" style={{ margin: "8px 0 16px" }}>
        Sert à afficher une distance approximative, à vol d&apos;oiseau, et à chercher des joueurs
        autour de vous. Ce n&apos;est pas obligatoire pour défier, et ce n&apos;est pas un itinéraire.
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
          onClick={() => {
            setMode("club");
            setCommunes([]);
          }}
        >
          Club de rattachement
        </button>
        <button
          type="button"
          className={`pill pill--sm ${mode === "domicile" ? "pill--primary" : "pill--outline"}`}
          onClick={() => {
            setMode("domicile");
            setCommunes([]);
            setSaisieLibre(false);
          }}
        >
          Pas de club
        </button>
      </div>

      {mode === "club" && !saisieLibre && (
        <div className="stack-col" style={{ maxWidth: 480 }}>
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
                onChange={(e) => setFiltreCp(e.target.value)}
                placeholder="facultatif"
                inputMode="numeric"
                aria-label="Filtrer les clubs par code postal"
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
          {requete.trim().length >= 2 && resultats.length === 0 && !rechercheErreur && status !== "saving" && (
            <p className="text-note">Aucun club enregistré sous ce nom.</p>
          )}
          <button type="button" className="btn-link" onClick={() => setSaisieLibre(true)}>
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
            void sauver({ ancre: "club", nom, codePostal: cp, codeCommune: codeCommune || undefined });
          }}
        >
          <label className="field">
            <span>Nom du club</span>
            <input value={nom} onChange={(e) => setNom(e.target.value)} required maxLength={80} aria-label="Nom du club" />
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
              required
              inputMode="numeric"
              aria-label="Code postal du club"
              autoComplete="postal-code"
            />
          </label>
          {communes.length > 1 && (
            <label className="field">
              <span>Commune</span>
              <select value={codeCommune} onChange={(e) => setCodeCommune(e.target.value)} required aria-label="Commune du club">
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
            <button type="submit" className="pill pill--primary pill--sm">
              Enregistrer
            </button>
            <button type="button" className="btn-link" onClick={() => setSaisieLibre(false)}>
              Revenir à la recherche
            </button>
          </div>
        </form>
      )}

      {mode === "domicile" && (
        <form
          className="stack-col"
          style={{ maxWidth: 420 }}
          onSubmit={(e) => {
            e.preventDefault();
            void sauver({ ancre: "domicile", codePostal: cp, codeCommune: codeCommune || undefined });
          }}
        >
          <p className="text-note" style={{ marginTop: 0 }}>
            Le code postal de votre domicile n&apos;est pas affiché. Les autres joueurs voient la commune et,
            s&apos;ils ont eux aussi un lieu, une distance arrondie.
          </p>
          <label className="field">
            <span>Code postal du domicile</span>
            <input
              value={cp}
              onChange={(e) => {
                setCp(e.target.value);
                setCommunes([]);
                setCodeCommune("");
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
                onChange={(e) => setCodeCommune(e.target.value)}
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
          <button type="submit" className="pill pill--primary pill--sm">
            Enregistrer
          </button>
        </form>
      )}

      {enregistre && (
        <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 4 }}>
          <button type="button" className="btn-link" onClick={() => setEdition(false)}>
            Annuler
          </button>
          <button type="button" className="btn-link" onClick={() => sauver({ ancre: null })}>
            Retirer ce lieu
          </button>
        </div>
      )}
      </div>
      )}
      <SectionStatusError status={status} message={message} />
    </>
  );
}
