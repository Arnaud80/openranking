"use client";

import { useState } from "react";
import Link from "next/link";
import { ChoixLieu } from "./choix-lieu";
import { SectionStatusBadge, useSectionStatus } from "./profile-status";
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

export type LieuAffiche = {
  ancre: AncreGeo;
  club: string | null;
  clubId: string | null;
  codePostal: string | null;
  codeCommune: string | null;
  commune: string;
};
type ResultatEnregistrement =
  | { ok: true; lieu: LieuAffiche | null }
  | { ok: false; erreur: string; communes?: CommuneTrouvee[] };

export function LieuJeuCard({
  initial,
  enregistrer,
  rechercher,
  rechercherVilles,
  resoudre,
}: {
  initial: LieuAffiche | null;
  enregistrer: (saisie: SaisieLieu) => Promise<ResultatEnregistrement>;
  rechercher: (texte: string) => Promise<ResultatRechercheClubs>;
  rechercherVilles: (texte: string) => Promise<ResultatVilles>;
  resoudre: (saisie: SaisieCodePostal) => Promise<ResultatSaisieLieu>;
}) {
  const { status, message, run, apaiser } = useSectionStatus();
  const [enregistre, setEnregistre] = useState(initial);
  const [edition, setEdition] = useState(!initial);
  const [lieu, setLieu] = useState<SaisieLieu | null>(null);
  const [communes, setCommunes] = useState<CommuneTrouvee[]>([]);
  const [manquant, setManquant] = useState(false);
  async function sauver(e: React.FormEvent) {
    e.preventDefault();
    setManquant(!lieu);
    if (!lieu) return;
    await run(async () => {
      const r = await enregistrer(lieu);
      if (r.ok) {
        setEnregistre(r.lieu);
        setEdition(false);
        setLieu(null);
      } else setCommunes(r.communes ?? []);
      return r;
    });
  }
  return (
    <>
      <div className="card-head-row">
        <h2 className="section-title">Lieu de jeu</h2>
        <SectionStatusBadge status={status} />
      </div>
      <p className="text-note card-intro">
        Sert à afficher une distance approximative, à vol d’oiseau, et à
        chercher des joueurs autour de vous.
      </p>
      {enregistre && !edition && (
        <div className="lieu-resume lieu-resume--choix">
          <p className="text-note">
            {enregistre.ancre === "club"
              ? "Club de rattachement"
              : "Ville de rattachement"}
          </p>
          <p className="lieu-resume-nom">
            {enregistre.club ?? enregistre.commune}
          </p>
          <p className="text-note">
            {enregistre.ancre === "club"
              ? `${enregistre.commune}${enregistre.codePostal ? ` (${enregistre.codePostal})` : ""}`
              : `Code postal ${enregistre.codePostal} · visible seulement par vous`}
          </p>
          <button
            className="pill pill--outline"
            type="button"
            onClick={() => {
              apaiser();
              setEdition(true);
            }}
          >
            Modifier
          </button>
          {enregistre.ancre === "club" && enregistre.clubId && (
            <p className="text-note" style={{ marginBottom: 0 }}>
              Fiche publique dans l’annuaire :{" "}
              <Link href={`/clubs/${enregistre.clubId}`}>
                Voir et compléter la fiche →
              </Link>
            </p>
          )}
        </div>
      )}
      {edition && (
        <form className="form-stack" onSubmit={sauver}>
          <fieldset className="lieu-groupe" disabled={status === "saving"}>
            <ChoixLieu
              rechercher={rechercher}
              rechercherVilles={rechercherVilles}
              resoudre={resoudre}
              communes={communes}
              clubInitial={enregistre?.club ?? ""}
              domicileInitial={
                enregistre?.ancre === "domicile"
                  ? (enregistre.codePostal ?? "")
                  : ""
              }
              modeInitial={enregistre?.ancre}
              onChange={setLieu}
              onCodePostalModifie={() => setCommunes([])}
              quandCreationFiche="à l’enregistrement"
              selectionInitialeClub={
                enregistre?.ancre === "club" && enregistre.club && enregistre.codeCommune
                  ? {
                      nom: enregistre.club,
                      commune: enregistre.commune,
                      codeCommune: enregistre.codeCommune,
                      codePostal: enregistre.codePostal,
                    }
                  : undefined
              }
            />
          </fieldset>
          {manquant && !lieu && (
            <p role="alert" className="field-error">
              Sélectionnez votre club ou votre ville.
            </p>
          )}
          <div className="ds-action-row">
            <button
              type="submit"
              className={`pill pill--accent${status === "saving" ? " pill--loading" : ""}`}
              disabled={status === "saving"}
              aria-busy={status === "saving"}
            >
              {status === "saving" && (
                <span className="spinner" aria-hidden="true" />
              )}
              {status === "saving"
                ? "Enregistrement…"
                : lieu?.ancre === "club"
                  ? "Enregistrer mon club"
                  : "Enregistrer mon lieu de jeu"}
            </button>
            {enregistre && (
              <button
                type="button"
                className="pill pill--outline"
                disabled={status === "saving"}
                onClick={() => {
                  setEdition(false);
                  setLieu(null);
                  setManquant(false);
                  apaiser();
                }}
              >
                Annuler
              </button>
            )}
          </div>
        </form>
      )}
      {status === "error" && message && (
        <p className="field-error" role="alert">
          {message}
        </p>
      )}
    </>
  );
}
