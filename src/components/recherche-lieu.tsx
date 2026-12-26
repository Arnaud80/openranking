"use client";

import { useEffect, useId, useRef, useState } from "react";

export type OptionLieu<T> = {
  id: string;
  libelle: string;
  detail: string;
  valeur: T;
};
export type ResultatOptions<T> =
  | { ok: true; options: OptionLieu<T>[]; plus?: boolean }
  | { ok: false; erreur: string };

/** Suggestions dans le flux : même contrat clavier que le classement, sans portail. */
export function RechercheLieu<T>({
  label,
  aide,
  valeur,
  onChange,
  rechercher,
  choisir,
  actif = true,
  obligatoire = false,
  erreur,
  onResultat,
  messageVide,
  manquant = false,
}: {
  label: string;
  aide?: string;
  valeur: string;
  onChange: (texte: string) => void;
  rechercher: (texte: string) => Promise<ResultatOptions<T>>;
  choisir: (valeur: T) => void;
  actif?: boolean;
  obligatoire?: boolean;
  erreur?: string;
  /** Appelé après chaque recherche résolue (issue #292 : état « aucun résultat »). */
  onResultat?: (etat: { requete: string; ok: boolean; nombre: number }) => void;
  /** Remplace le message générique « Aucun résultat pour cette recherche. » */
  messageVide?: string;
  /** Champ obligatoire vide : libellé et contour en `--down`, aria-invalid (issue #295). */
  manquant?: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const [reponse, setReponse] = useState<{
    requete: string;
    resultat: ResultatOptions<T>;
  } | null>(null);
  const [attente, setAttente] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [index, setIndex] = useState(-1);
  const [essai, setEssai] = useState(0);
  const q = valeur.trim();
  const resultat = reponse?.requete === q ? reponse.resultat : null;
  const options = resultat?.ok ? resultat.options : [];
  const visible = actif && ouvert && q.length >= 2;
  const messageErreur =
    erreur || (actif && resultat && !resultat.ok ? resultat.erreur : "");

  useEffect(() => {
    let courant = true;
    setIndex(-1);
    if (!actif || q.length < 2) {
      setAttente(false);
      return;
    }
    setAttente(true);
    const timer = setTimeout(async () => {
      let resultat: ResultatOptions<T>;
      try {
        resultat = await rechercher(q);
      } catch {
        resultat = {
          ok: false,
          erreur: "La recherche est indisponible. Réessayez.",
        };
      }
      if (!courant) return;
      setReponse({ requete: q, resultat });
      setAttente(false);
      onResultat?.({
        requete: q,
        ok: resultat.ok,
        nombre: resultat.ok ? resultat.options.length : 0,
      });
    }, 300);
    return () => {
      courant = false;
      clearTimeout(timer);
    };
  }, [q, actif, rechercher, essai, onResultat]);

  useEffect(() => {
    if (visible && index >= 0)
      optionsRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, visible]);

  function selectionner(option: OptionLieu<T>) {
    setOuvert(false);
    setIndex(-1);
    choisir(option.valeur);
  }
  const chargement = visible && attente;
  return (
    <div className="recherche-lieu">
      <label className={`field${manquant ? " field--manquant" : ""}`} htmlFor={id}>
        <span>{label}</span>
      </label>
      <input
        id={id}
        ref={inputRef}
        className="recherche-lieu-saisie"
        value={valeur}
        maxLength={100}
        required={obligatoire}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible && options.length > 0}
        aria-controls={visible && options.length ? `${id}-liste` : undefined}
        aria-activedescendant={
          visible && index >= 0 && options[index]
            ? `${id}-option-${index}`
            : undefined
        }
        aria-describedby={`${id}-aide ${id}-statut${messageErreur ? ` ${id}-erreur` : ""}`}
        aria-invalid={!!erreur || manquant || undefined}
        onChange={(e) => {
          setIndex(-1);
          setReponse(null);
          setOuvert(true);
          onChange(e.target.value);
        }}
        onFocus={() => setOuvert(true)}
        onBlur={() => {
          setOuvert(false);
          setIndex(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (ouvert) e.preventDefault();
            setOuvert(false);
            setIndex(-1);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (!options.length) return;
            e.preventDefault();
            setOuvert(true);
            setIndex((i) =>
              e.key === "ArrowDown"
                ? (i + 1) % options.length
                : i <= 0
                  ? options.length - 1
                  : i - 1,
            );
          }
          if (e.key === "Enter" && ouvert) {
            // Pas de choix implicite du premier résultat, ni de soumission du parent.
            e.preventDefault();
            if (options[index]) selectionner(options[index]);
          }
          if (e.key === "Tab") {
            setOuvert(false);
            setIndex(-1);
          }
        }}
      />
      <p id={`${id}-aide`} className="text-note recherche-lieu-aide">
        {aide || "Sélectionnez une proposition."}
      </p>
      {chargement && (
        <p className="text-note statut-chargement">
          <span className="spinner" aria-hidden="true" />
          Recherche…
        </p>
      )}
      {visible && options.length > 0 && !attente && (
        <div
          ref={optionsRef}
          id={`${id}-liste`}
          className="recherche-lieu-liste"
          role="listbox"
          aria-label={label}
        >
          {options.map((option, i) => (
            <div
              key={option.id}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={i === index}
              className="recherche-lieu-option"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => selectionner(option)}
            >
              <span className="recherche-lieu-nom">{option.libelle}</span>
              <span className="text-note">{option.detail}</span>
            </div>
          ))}
        </div>
      )}
      {visible && resultat?.ok && !attente && !options.length && (
        <p className="text-note">
          {messageVide ?? "Aucun résultat pour cette recherche."}
        </p>
      )}
      {visible && resultat?.ok && resultat.plus && !attente && (
        <p className="text-note">
          Les meilleurs résultats sont affichés. Précisez le nom ou la ville
          pour affiner.
        </p>
      )}
      {messageErreur && (
        <p id={`${id}-erreur`} className="field-error">
          {messageErreur}
        </p>
      )}
      {actif && resultat && !resultat.ok && !attente && (
        <button
          type="button"
          className="pill pill--outline"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setEssai((x) => x + 1);
            inputRef.current?.focus();
          }}
        >
          Réessayer
        </button>
      )}
      <span id={`${id}-statut`} role="status" className="sr-only">
        {chargement
          ? "Recherche en cours."
          : visible && resultat
            ? resultat.ok
              ? options.length === 0
                ? (messageVide ?? "Aucun résultat pour cette recherche.")
                : `${options.length} proposition${options.length > 1 ? "s" : ""}${resultat.plus ? ", liste limitée" : ""}. Utilisez les flèches puis Entrée pour choisir.`
              : resultat.erreur
            : ""}
      </span>
    </div>
  );
}
