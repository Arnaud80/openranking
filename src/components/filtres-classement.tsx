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
  const [boite, setBoite] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    setSaisie(valeur ?? "");
    setSuggestions([]);
    setOuvert(false);
  }, [valeur]);

  useEffect(() => {
    const q = saisie.trim();
    if (q.length < 1 || q === (valeur ?? "")) {
      setSuggestions([]);
      setChargement(false);
      return;
    }
    let annule = false;
    setChargement(true);
    const timer = setTimeout(() => {
      suggerer(q).then((lignes) => {
        if (annule) return;
        setSuggestions(lignes);
        setChargement(false);
        setOuvert(true);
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
            style={{ top: boite.top, left: boite.left, width: boite.width }}
          >
            {chargement && suggestions.length === 0 ? (
              <p className="filtre-suggestion-vide statut-chargement">
                <span className="spinner" aria-hidden="true" />
                Recherche…
              </p>
            ) : suggestions.length === 0 ? (
              <p className="filtre-suggestion-vide">Aucun résultat.</p>
            ) : (
              suggestions.map((ligne) => (
                <button
                  key={ligne.id ?? `${ligne.kind}-${ligne.libelle}`}
                  type="button"
                  role="option"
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
        {etiquette}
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
          aria-expanded={montreListe}
          aria-controls={listeId}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={placeholder}
          onChange={(event) => {
            setSaisie(event.target.value);
            setOuvert(true);
          }}
          onFocus={() => {
            if (saisie.trim().length > 0 && saisie.trim() !== (valeur ?? "")) setOuvert(true);
          }}
          onBlur={() => {
            if (saisie.trim() === "" && valeur) {
              onEffacer();
              return;
            }
            if (saisie.trim() !== (valeur ?? "")) setSaisie(valeur ?? "");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (suggestions[0]) choisir(suggestions[0]);
          }}
        />
        {valeur && (
          <button type="button" className="filtre-effacer" aria-label={libelleEffacer} onClick={onEffacer}>
            ×
          </button>
        )}
      </span>
      {liste}
    </label>
  );
}
