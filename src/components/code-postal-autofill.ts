"use client";

import { useCallback, useEffect, useRef, useState, type AnimationEvent, type ChangeEvent, type FocusEvent, type RefCallback } from "react";
import { codePostalNouveau } from "@/lib/geo";

const ANIMATION = "onAutoFillStart";

/**
 * Chrome écrit un code postal sans événement `input`, donc un champ contrôlé
 * par React ne lance pas la recherche. On relit la valeur au blur, au `change`
 * natif, quand le style d'autoremplissage s'applique, et peu après l'apparition
 * du champ (remplissage au chargement, avant les écouteurs).
 */
export function useValeurAutofill(valeur: string, appliquer: (suivant: string) => void) {
  const valeurRef = useRef(valeur);
  const appliquerRef = useRef(appliquer);
  valeurRef.current = valeur;
  appliquerRef.current = appliquer;
  const [noeud, setNoeud] = useState<HTMLInputElement | null>(null);

  const ref: RefCallback<HTMLInputElement> = useCallback((node) => {
    setNoeud((actuel) => (actuel === node ? actuel : node));
  }, []);

  function publier(brut: string) {
    const suivant = codePostalNouveau(valeurRef.current, brut);
    if (suivant === null) return;
    appliquerRef.current(suivant);
  }
  const publierRef = useRef(publier);
  publierRef.current = publier;

  useEffect(() => {
    if (!noeud) return;
    const sync = () => publierRef.current(noeud.value);
    noeud.addEventListener("change", sync);
    const tot = window.setTimeout(sync, 50);
    const tard = window.setTimeout(sync, 400);
    return () => {
      noeud.removeEventListener("change", sync);
      window.clearTimeout(tot);
      window.clearTimeout(tard);
    };
  }, [noeud]);

  return {
    ref,
    onChange: (e: ChangeEvent<HTMLInputElement>) => publier(e.target.value),
    onBlur: (e: FocusEvent<HTMLInputElement>) => publier(e.currentTarget.value),
    onAnimationStart: (e: AnimationEvent<HTMLInputElement>) => {
      if (e.animationName !== ANIMATION) return;
      const el = e.currentTarget;
      publier(el.value);
      requestAnimationFrame(() => publier(el.value));
    },
  };
}
