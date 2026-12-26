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
  champsManquantsClub,
  libelleCreationFiche,
  messageAucunClub,
  phraseFichePubliqueAVenir,
  LIBELLE_VALIDATION_CLUB,
  LIEN_CLUB_ABSENT,
  type EtatRechercheClub,
  type SelectionInitialeClub,
} from "@/lib/creation-club-ux";

export function ClubLieuChamps({
  rechercher,
  rechercherVilles,
  onChange,
  actif = true,
  nomInitial = "",
  quandCreationFiche = "à l’enregistrement de ce formulaire",
  selectionInitiale,
}: {
  rechercher: (q: string) => Promise<ResultatRechercheClubs>;
  rechercherVilles: (q: string) => Promise<ResultatVilles>;
  onChange: (saisie: SaisieLieu | null) => void;
  actif?: boolean;
  nomInitial?: string;
  /** Moment où la fiche publique est créée, pour l'encart et le résumé (issue #292). */
  quandCreationFiche?: string;
  /** Club déjà enregistré : rouvre le formulaire pré-rempli et émet la saisie courante (issue #295). */
  selectionInitiale?: SelectionInitialeClub;
}) {
  const resumeRef = useRef<HTMLDivElement>(null);
  const nomRef = useRef<HTMLInputElement>(null);
  const requeteAjoutRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const emissionInitialeFaite = useRef(false);
  // Issue #295 : à la réouverture avec un club enregistré, le formulaire
  // s'ouvre directement pré-rempli (nom + ville).
  const [requete, setRequete] = useState(nomInitial || selectionInitiale?.nom || "");
  const [ajout, setAjout] = useState(() => !!selectionInitiale);
  const [club, setClub] = useState<ClubConnu | null>(null);
  const [nom, setNom] = useState(() => selectionInitiale?.nom ?? "");
  const [texteVille, setTexteVille] = useState(() => selectionInitiale?.commune ?? "");
  const [ville, setVille] = useState<VilleClub | null>(() =>
    selectionInitiale
      ? {
          code: selectionInitiale.codeCommune,
          nom: selectionInitiale.commune,
          codesPostaux: selectionInitiale.codePostal ? [selectionInitiale.codePostal] : [],
        }
      : null,
  );
  const [replie, setReplie] = useState(false);
  const [etatRecherche, setEtatRecherche] = useState<EtatRechercheClub>(null);
  const [manquants, setManquants] = useState({ nom: false, ville: false });

  // Issue #295 : émet la saisie courante une fois au montage (réouverture
  // avec club enregistré) pour que le bouton d'enregistrement du parent
  // fonctionne immédiatement. Garde-fou par ref : une seule émission.
  useEffect(() => {
    if (selectionInitiale && !emissionInitialeFaite.current) {
      emissionInitialeFaite.current = true;
      onChangeRef.current({
        ancre: "club",
        nom: selectionInitiale.nom,
        codePostal: "",
        codeCommune: selectionInitiale.codeCommune,
      });
    }
  });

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
  // Issue #295 : validation explicite du choix (plus de repli automatique
  // à la sélection de la ville). Les champs vides sont marqués manquants.
  function valider() {
    const m = champsManquantsClub(nom, ville);
    setManquants(m);
    if (m.nom) {
      nomRef.current?.focus();
      return;
    }
    if (!m.ville) setReplie(true);
  }
  // L'encart « fiche publique » ne s'affiche que si la saisie diffère de
  // l'initiale (à la réouverture sans modification, aucune fiche n'est créée).
  const saisieModifiee =
    !selectionInitiale ||
    nom.trim() !== selectionInitiale.nom ||
    (ville?.code ?? "") !== selectionInitiale.codeCommune;
  if (club || (replie && ville))
    return (
      <div
        ref={resumeRef}
        tabIndex={-1}
        aria-label={club || selectionInitiale ? "Club choisi" : "Nouveau club"}
        className="lieu-resume lieu-resume--choix"
      >
        <p className="text-note">{club || selectionInitiale ? "Club choisi" : "Nouveau club"}</p>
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
        <label className={`field${manquants.nom ? " field--manquant" : ""}`}>
          <span>Nom du club</span>
          <input
            ref={nomRef}
            value={nom}
            required={ajout}
            maxLength={80}
            aria-invalid={manquants.nom || undefined}
            onChange={(e) => {
              setNom(e.target.value);
              setManquants((m) => ({ ...m, nom: false }));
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
          manquant={manquants.ville}
          rechercher={rechercherOptionsVilles}
          onChange={(q) => {
            setTexteVille(q);
            setVille(null);
            setManquants((m) => ({ ...m, ville: false }));
            onChange(null);
          }}
          choisir={(v) => {
            setVille(v);
            setTexteVille(v.nom);
            setManquants((m) => ({ ...m, ville: false }));
            emettre(nom, v);
          }}
        />
        {(!selectionInitiale || saisieModifiee) && (
          <EncartFichePublique quand={quandCreationFiche} />
        )}
        <button
          type="button"
          className="pill pill--primary lieu-ajout"
          onClick={valider}
        >
          {LIBELLE_VALIDATION_CLUB}
        </button>
      </div>
    </div>
  );
}
