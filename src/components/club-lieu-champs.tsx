"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RechercheLieu } from "./recherche-lieu";
import { EncartFichePublique } from "./encart-fiche-publique";
import { libelleCommune, departementCommune } from "@/lib/departements";
import { cleNomClub } from "@/lib/geo";
import type { ClubConnu } from "@/lib/geo";
import type { VilleClub } from "@/lib/club-adresse";
import type { ResultatVilles } from "@/lib/communes-geo";
import type { ResultatRechercheClubs } from "@/lib/clubs";
import type { SaisieLieu } from "@/lib/geocodage";
import {
  aucunClubTrouve,
  libelleCreationFiche,
  messageAucunClub,
  phraseFichePubliqueAVenir,
  LIEN_CLUB_ABSENT,
  type EtatRechercheClub,
} from "@/lib/creation-club-ux";

export function ClubLieuChamps({
  rechercher,
  rechercherVilles,
  onChange,
  actif = true,
  nomInitial = "",
  quandCreationFiche = "à l’enregistrement de ce formulaire",
}: {
  rechercher: (q: string) => Promise<ResultatRechercheClubs>;
  rechercherVilles: (q: string) => Promise<ResultatVilles>;
  onChange: (saisie: SaisieLieu | null) => void;
  actif?: boolean;
  nomInitial?: string;
  /** Moment où la fiche publique est créée, pour l'encart et le résumé (issue #292). */
  quandCreationFiche?: string;
}) {
  const resumeRef = useRef<HTMLDivElement>(null);
  const nomRef = useRef<HTMLInputElement>(null);
  const requeteAjoutRef = useRef<string | null>(null);
  const [requete, setRequete] = useState(nomInitial);
  const [ajout, setAjout] = useState(false);
  const [club, setClub] = useState<ClubConnu | null>(null);
  const [nom, setNom] = useState("");
  const [texteVille, setTexteVille] = useState("");
  const [ville, setVille] = useState<VilleClub | null>(null);
  const [replie, setReplie] = useState(false);
  const [etatRecherche, setEtatRecherche] = useState<EtatRechercheClub>(null);
  useEffect(() => {
    if (club || replie) resumeRef.current?.focus();
  }, [club, replie]);
  useEffect(() => {
    if (ajout && !replie) nomRef.current?.focus();
  }, [ajout, replie]);
  const rechercherOptionsClubs = useCallback(
    async (q: string) => {
      const r = await rechercher(q);
      return r.ok
        ? {
            ok: true as const,
            plus: r.plus,
            options: r.clubs.map((c) => ({
              id: c.id,
              libelle: c.nom,
              detail:
                libelleCommune(c.commune, c.codeCommune, c.codePostal) +
                (r.clubs.some(
                  (autre) =>
                    autre.id !== c.id &&
                    cleNomClub(autre.nom) === cleNomClub(c.nom) &&
                    autre.commune === c.commune,
                )
                  ? ` · ${c.rue || c.codePostal || "Adresse à compléter"}`
                  : ""),
              valeur: c,
            })),
          }
        : r;
    },
    [rechercher],
  );
  const rechercherOptionsVilles = useCallback(
    async (q: string) => {
      const r = await rechercherVilles(q);
      return r.ok
        ? {
            ok: true as const,
            plus: r.plus,
            options: r.villes.map((v) => ({
              id: v.code,
              libelle: v.nom,
              detail: departementCommune(v.code),
              valeur: v,
            })),
          }
        : r;
    },
    [rechercherVilles],
  );
  function emettre(prochainNom: string, prochaineVille: VilleClub | null) {
    onChange(
      prochainNom.trim() && prochaineVille
        ? {
            ancre: "club",
            nom: prochainNom.trim(),
            codePostal: "",
            codeCommune: prochaineVille.code,
          }
        : null,
    );
  }
  // Issue #292 (A) : l'action de création n'apparaît en bouton primaire que
  // lorsque la recherche ne retourne aucun résultat ; sinon un lien discret.
  const aucun = aucunClubTrouve(etatRecherche, requete);
  function ouvrirAjout() {
    // Garder la liste en place jusqu'au clic : le blur du champ
    // la repliait avant mouseup et déplaçait ce bouton sous le pointeur.
    const prochainNom = requeteAjoutRef.current === requete ? nom : requete.trim();
    requeteAjoutRef.current = requete;
    setNom(prochainNom);
    setAjout(true);
    emettre(prochainNom, ville);
  }
  if (club || (replie && ville))
    return (
      <div
        ref={resumeRef}
        tabIndex={-1}
        aria-label={club ? "Club choisi" : "Nouveau club"}
        className="lieu-resume lieu-resume--choix"
      >
        <p className="text-note">{club ? "Club choisi" : "Nouveau club"}</p>
        <p className="lieu-resume-nom">{club?.nom ?? nom}</p>
        <p className="text-note">
          {club
            ? libelleCommune(club.commune, club.codeCommune, club.codePostal)
            : libelleCommune(ville!.nom, ville!.code)}
        </p>
        <button
          type="button"
          className="pill pill--outline"
          onClick={() => {
            if (club) {
              setClub(null);
              onChange(null);
            }
            setReplie(false);
          }}
        >
          Modifier
        </button>
        {!club && (
          <p className="text-note">{phraseFichePubliqueAVenir(quandCreationFiche)}</p>
        )}
      </div>
    );
  return (
    <div className="stack-col club-lieu-champs">
      <div hidden={ajout}>
        <RechercheLieu
          label="Rechercher mon club"
          aide="Par nom de club ou ville."
          valeur={requete}
          onChange={setRequete}
          actif={actif && !ajout}
          rechercher={rechercherOptionsClubs}
          onResultat={setEtatRecherche}
          messageVide={messageAucunClub(requete)}
          choisir={(c) => {
            setClub(c);
            onChange({ ancre: "club", clubId: c.id });
          }}
        />
        {aucun ? (
          <button
            type="button"
            className="pill pill--primary lieu-ajout"
            onMouseDown={(e) => e.preventDefault()}
            onClick={ouvrirAjout}
          >
            {libelleCreationFiche(requete)}
          </button>
        ) : (
          <button
            type="button"
            className="btn-link lieu-ajout"
            onMouseDown={(e) => e.preventDefault()}
            onClick={ouvrirAjout}
          >
            {LIEN_CLUB_ABSENT}
          </button>
        )}
      </div>
      <div hidden={!ajout} className="stack-col">
        <button
          type="button"
          className="pill pill--outline lieu-retour"
          onClick={() => {
            setAjout(false);
            onChange(null);
          }}
        >
          Revenir à la recherche
        </button>
        <label className="field">
          <span>Nom du club</span>
          <input
            ref={nomRef}
            value={nom}
            required={ajout}
            maxLength={80}
            onChange={(e) => {
              setNom(e.target.value);
              emettre(e.target.value, ville);
            }}
          />
        </label>
        <RechercheLieu
          label="Ville du club"
          aide={
            ville
              ? departementCommune(ville.code)
              : "Sélectionnez la ville dans les propositions."
          }
          valeur={texteVille}
          obligatoire={ajout}
          actif={actif && ajout && !ville}
          rechercher={rechercherOptionsVilles}
          onChange={(q) => {
            setTexteVille(q);
            setVille(null);
            onChange(null);
          }}
          choisir={(v) => {
            setVille(v);
            setTexteVille(v.nom);
            emettre(nom, v);
            if (nom.trim()) setReplie(true);
          }}
        />
        <EncartFichePublique quand={quandCreationFiche} />
      </div>
    </div>
  );
}
