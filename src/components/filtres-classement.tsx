"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RAYONS_KM, type RayonKm } from "@/lib/geo";
import { hrefClassement, type PageClassement } from "@/lib/classement-page";
import { libelleTypeLieu, type SuggestionLieu } from "@/lib/suggestion-lieu";

type Suggerer = (prefixe: string) => Promise<SuggestionLieu[]>;

/**
 * Distance, ou ville, ou club. Choisir une ville ou un club remet la
 * distance sur Nationale. Changer un filtre revient à la première page.
 * Sans session, une distance mène à la connexion ; le lieu reste utilisable.
 */
export function FiltresClassement({
  base,
  rayon,
  ville,
  clubId,
  clubNom,
  connecte,
  suggerer,
  className,
}: {
  base: PageClassement;
  rayon: RayonKm | null;
  ville: string | null;
  clubId: string | null;
  clubNom: string | null;
  connecte: boolean;
  suggerer: Suggerer;
  className?: string;
}) {
  const router = useRouter();

  function aller(suivant: { rayon: RayonKm | null; ville: string | null; club: string | null }) {
    const href = hrefClassement(base, 1, suivant.rayon, { ville: suivant.ville, club: suivant.club });
    if (!connecte && suivant.rayon != null) {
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
            aller({ rayon: prochain, ville, club: clubId });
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
        valeur={clubId ? clubNom : ville}
        suggerer={suggerer}
        onChoisir={(ligne) => {
          if (ligne.kind === "club") {
            if (!ligne.id) return;
            aller({ rayon: null, ville: null, club: ligne.id });
            return;
          }
          aller({ rayon: null, ville: ligne.libelle, club: null });
        }}
        onEffacer={() => aller({ rayon, ville: null, club: null })}
      />
    </div>
  );
}

function ChampFiltre({
  valeur,
  suggerer,
  onChoisir,
  onEffacer,
}: {
  valeur: string | null;
  suggerer: Suggerer;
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
                  <span className="filtre-suggestion-detail">{libelleTypeLieu(ligne.kind)}</span>
                </button>
              ))
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <label className="field filtre-lieu">
      <span className="filtre-etiquette">
        Ville ou club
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
          placeholder="Nom de la ville ou du club"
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
          <button type="button" className="filtre-effacer" aria-label="Retirer le lieu" onClick={onEffacer}>
            ×
          </button>
        )}
      </span>
      {liste}
    </label>
  );
}
