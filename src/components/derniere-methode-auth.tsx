"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  abonnerMethodeAuth,
  lireDerniereMethode,
  memoriserDerniereMethode,
  type MethodeAuth,
} from "@/lib/methode-auth";

function aucuneMethode(): MethodeAuth | null {
  return null;
}

export function useDerniereMethode(): MethodeAuth | null {
  return useSyncExternalStore(abonnerMethodeAuth, lireDerniereMethode, aucuneMethode);
}

export function BadgeDerniereMethode({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return <span className="auth-derniere">Dernière utilisée</span>;
}

/** Le séparateur « ou » est le choix email : le badge s'y pose quand c'est
 * cette méthode qui a servi la dernière fois sur cet appareil.
 * `marquerDerniere` reste faux sur l'inscription : la pastille n'y a pas de sens. */
export function SeparateurAuth({
  children,
  marquerDerniere = true,
}: {
  children: string;
  marquerDerniere?: boolean;
}) {
  const derniere = useDerniereMethode();
  return (
    <p className="auth-sep">
      <span>{children}</span>
      <BadgeDerniereMethode visible={marquerDerniere && derniere === "email"} />
    </p>
  );
}

/** Pose la méthode réellement utilisée dès qu'une session existe, y compris
 * pour une connexion antérieure à l'affichage du badge. */
export function MemoriserMethodeAuth({ methode }: { methode: MethodeAuth | null }) {
  useEffect(() => {
    if (methode) memoriserDerniereMethode(methode);
  }, [methode]);
  return null;
}
