"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * <details> natif n'a pas de "light dismiss" : ni au clic extérieur, ni lors
 * d'une navigation Next.js (pas de rechargement de page, le header reste
 * monté). On ferme donc explicitement dans ces deux cas.
 */
export function HeaderMenu({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    function fermerSiExterieur(e: MouseEvent) {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) {
        ref.current.open = false;
      }
    }
    document.addEventListener("click", fermerSiExterieur);
    return () => document.removeEventListener("click", fermerSiExterieur);
  }, []);

  return (
    <details className="header-menu" ref={ref}>
      {children}
    </details>
  );
}
