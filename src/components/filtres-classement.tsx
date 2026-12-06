"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RAYONS_KM, type RayonKm } from "@/lib/geo";
import { hrefClassement, type PageClassement } from "@/lib/classement-page";
import { libelleTypeLieu, type SuggestionLieu } from "@/lib/suggestion-lieu";

type Suggerer = (prefixe: string) => Promise<SuggestionLieu[]>;

/**
 * Distance, ville ou club, ou joueur. Choisir une ville, un club ou un
 * joueur retire les autres filtres. Le joueur se cherche par son prénom,
 * son nom, ou les deux à la suite. Changer un filtre revient à la première
 * page. Sans session, une distance mène à la connexion ; le lieu et le
 * joueur restent utilisables.
 */
export function FiltresClassement({
  base,
  rayon,
  ville,
  clubId,
  clubNom,
  joueurId,
  joueurNom,
  connecte,
  suggerer,
  suggererJoueur,
  className,
}: {
  base: PageClassement;
  rayon: RayonKm | null;
  ville: string | null;
  clubId: string | null;
  clubNom: string | null;
  joueurId: string | null;
  joueurNom: string | null;
  connecte: boolean;
  suggerer: Suggerer;
  suggererJoueur: Suggerer;
  className?: string;
}) {
  const router = useRouter();

  function aller(suivant: {
    rayon: RayonKm | null;
    ville: string | null;
    club: string | null;
    joueur: string | null;
  }) {
    const href = hrefClassement(base, 1, suivant.rayon, {
      ville: suivant.ville,
      club: suivant.club,
      joueur: suivant.joueur,
    });
    if (!connecte && suivant.rayon != null && suivant.joueur == null) {
      router.push(`/login?next=${encodeURIComponent(href)}`);
      return;
    }
    router.push(href);
  }

  return (
    <div className={`filtres-classement${className ? ` ${className}` : ""}`}>
      <label className="field">
        <span>Distance</span>
        <select
          value={rayon ?? ""}
          onChange={(event) => {
            const valeur = event.target.value;
            const prochain = valeur === "" ? null : RAYONS_KM.find((r) => String(r) === valeur) ?? null;
            aller({ rayon: prochain, ville, club: clubId, joueur: null });
          }}
        >
          <option value="">Nationale</option>
          {RAYONS_KM.map((r) => (
            <option key={r} value={r}>
              {r} km
            </option>
          ))}
        </select>
      </label>
      <ChampFiltre
        className="filtre-lieu"
        etiquette="Ville ou club"
        placeholder="Nom de la ville ou du club"
        libelleEffacer="Retirer le lieu"
        valeur={clubId ? clubNom : ville}
        suggerer={suggerer}
        detail={(ligne) => libelleTypeLieu(ligne.kind)}
        onChoisir={(ligne) => {
          if (ligne.kind === "club") {
            if (!ligne.id) return;
            aller({ rayon: null, ville: null, club: ligne.id, joueur: null });
            return;
          }
          aller({ rayon: null, ville: ligne.libelle, club: null, joueur: null });
        }}
        onEffacer={() => aller({ rayon, ville: null, club: null, joueur: joueurId })}
      />
      <ChampFiltre
        className="filtre-joueur"
        etiquette="Joueur"
        placeholder="Prénom ou nom"
        libelleEffacer="Retirer le joueur"
        valeur={joueurId ? joueurNom : null}
        suggerer={suggererJoueur}
        detail={(ligne) => ligne.detail?.trim() || "joueur"}
        onChoisir={(ligne) => {
          if (!ligne.id) return;
          aller({ rayon: null, ville: null, club: null, joueur: ligne.id });
        }}
        onEffacer={() => aller({ rayon, ville, club: clubId, joueur: null })}
      />
    </div>
  );
}

function ChampFiltre({
  className,
  etiquette,
  placeholder,
  libelleEffacer,
  valeur,
  suggerer,
  detail,
  onChoisir,
  onEffacer,
}: {
  className: string;
  etiquette: string;
  placeholder: string;
  libelleEffacer: string;
  valeur: string | null;
  suggerer: Suggerer;
  detail: (ligne: SuggestionLieu) => string;
  onChoisir: (ligne: SuggestionLieu) => void;
  onEffacer: () => void;
}) {
  const reactId = useId();
  const listeId = `${reactId}-liste`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listeRef = useRef<HTMLDivElement>(null);
  const [saisie, setSaisie] = useState(valeur ?? "");
  const [suggestions, setSuggestions] = useState<SuggestionLieu[]>([]);
  const [chargement, setChargement] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [indexActif, setIndexActif] = useState(-1);
  const [erreur, setErreur] = useState(false);
  const [boite, setBoite] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    setSaisie(valeur ?? "");
    setSuggestions([]);
    setOuvert(false);
    setIndexActif(-1);
  }, [valeur]);

  useEffect(() => {
    const q = saisie.trim();
    if (q.length < 1 || q === (valeur ?? "")) {
      setSuggestions([]);
      setChargement(false);
      setErreur(false);
      return;
    }
    let annule = false;
    setErreur(false);
    setChargement(true);
    const timer = setTimeout(() => {
      suggerer(q).then((lignes) => {
        if (annule) return;
        setSuggestions(lignes);
        setIndexActif(-1);
        setChargement(false);
        setOuvert(true);
      }).catch(() => {
        if (annule) return;
        setSuggestions([]);
        setIndexActif(-1);
        setErreur(true);
        setChargement(false);
      });
    }, 300);
    return () => {
      annule = true;
      clearTimeout(timer);
    };
  }, [saisie, suggerer, valeur]);

  const montreListe = ouvert && saisie.trim().length > 0 && saisie.trim() !== (valeur ?? "");

  useEffect(() => {
    if (!montreListe) return;
    function placer() {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      setBoite({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
    placer();
    window.addEventListener("scroll", placer, true);
    window.addEventListener("resize", placer);
    return () => {
      window.removeEventListener("scroll", placer, true);
      window.removeEventListener("resize", placer);
    };
  }, [montreListe, suggestions, chargement]);

  useEffect(() => {
    if (!montreListe) return;
    function fermer(event: PointerEvent) {
      const cible = event.target;
      if (!(cible instanceof Node)) return;
      if (inputRef.current?.contains(cible)) return;
      if (listeRef.current?.contains(cible)) return;
      setOuvert(false);
    }
    function echap(event: KeyboardEvent) {
      if (event.key === "Escape") setOuvert(false);
    }
    document.addEventListener("pointerdown", fermer);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", fermer);
      document.removeEventListener("keydown", echap);
    };
  }, [montreListe]);

  useEffect(() => {
    if (montreListe && indexActif >= 0) {
      listeRef.current?.children[indexActif]?.scrollIntoView({ block: "nearest" });
    }
  }, [indexActif, montreListe]);

  function choisir(ligne: SuggestionLieu) {
    setOuvert(false);
    onChoisir(ligne);
  }

  const liste =
    montreListe && boite && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={listeRef}
            id={listeId}
            className="filtre-suggestions"
            role="listbox"
            aria-label={etiquette}
            aria-busy={chargement}
            style={{ top: boite.top, left: boite.left, width: boite.width }}
          >
            {chargement && suggestions.length === 0 ? (
              <p className="filtre-suggestion-vide statut-chargement">
                <span className="spinner" aria-hidden="true" />
                Recherche…
              </p>
            ) : suggestions.length === 0 ? (
              <p className="filtre-suggestion-vide">{erreur ? "Recherche indisponible. Réessayez." : "Aucun résultat."}</p>
            ) : (
              suggestions.map((ligne, index) => (
                <button
                  key={ligne.id ?? `${ligne.kind}-${ligne.libelle}`}
                  type="button"
                  role="option"
                  id={`${listeId}-${index}`}
                  aria-selected={index === indexActif}
                  tabIndex={-1}
                  className="filtre-suggestion"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choisir(ligne)}
                >
                  <span>{ligne.libelle}</span>
                  <span className="filtre-suggestion-detail">{detail(ligne)}</span>
                </button>
              ))
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <label className={`field ${className}`}>
      <span className="filtre-etiquette">
        <span id={`${reactId}-etiquette`}>{etiquette}</span>
        {chargement && (
          <span className="statut-chargement filtre-recherche">
            <span className="spinner" aria-hidden="true" />
            Recherche…
          </span>
        )}
      </span>
      <span className="filtre-saisie">
        <input
          ref={inputRef}
          type="text"
          value={saisie}
          role="combobox"
          aria-labelledby={`${reactId}-etiquette`}
          aria-expanded={montreListe && !!boite}
          aria-controls={montreListe && boite ? listeId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={montreListe && boite && suggestions[indexActif] ? `${listeId}-${indexActif}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(event) => {
            setSaisie(event.target.value);
            setSuggestions([]);
            setIndexActif(-1);
            setOuvert(true);
          }}
          onFocus={() => {
            if (saisie.trim().length > 0 && saisie.trim() !== (valeur ?? "")) setOuvert(true);
          }}
          onBlur={() => {
            setOuvert(false);
            setIndexActif(-1);
            if (saisie.trim() === "" && valeur) {
              onEffacer();
              return;
            }
            if (saisie.trim() !== (valeur ?? "")) setSaisie(valeur ?? "");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOuvert(false);
              setIndexActif(-1);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!suggestions.length) return;
              event.preventDefault();
              setOuvert(true);
              setIndexActif(index => event.key === "ArrowDown"
                ? (index + 1) % suggestions.length
                : (index <= 0 ? suggestions.length : index) - 1);
            } else if (event.key === "Enter" && montreListe) {
              event.preventDefault();
              const ligne = suggestions[indexActif >= 0 ? indexActif : 0];
              if (ligne) choisir(ligne);
            }
          }}
        />
        {valeur && (
          <button type="button" className="filtre-effacer" aria-label={libelleEffacer} onClick={onEffacer}>
            ×
          </button>
        )}
      </span>
      <span role="status" className="sr-only filtre-statut">
        {chargement ? "Recherche en cours." : erreur ? "Recherche indisponible. Réessayez." : montreListe ? `${suggestions.length} résultat${suggestions.length === 1 ? "" : "s"}. Utilisez les flèches puis Entrée pour choisir.` : ""}
      </span>
      {liste}
    </label>
  );
}
