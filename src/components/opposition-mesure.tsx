"use client";

import { useEffect, useState } from "react";
import { accepterMesure, mesureRefusee, refuserMesure } from "@/lib/mesure-audience";

/** Lien d'opposition à la mesure Vercel, sur cet appareil seulement. */
export function OppositionMesure() {
  const [refuse, setRefuse] = useState(false);
  const [pret, setPret] = useState(false);

  useEffect(() => {
    setRefuse(mesureRefusee());
    setPret(true);
  }, []);

  if (!pret) return null;

  if (refuse) {
    return (
      <p>
        Vercel ne mesure plus vos visites sur cet appareil.{" "}
        <button
          type="button"
          className="btn-link"
          onClick={() => {
            accepterMesure();
            setRefuse(false);
          }}
        >
          Mesurer à nouveau avec Vercel
        </button>
      </p>
    );
  }

  return (
    <p>
      <button
        type="button"
        className="btn-link"
        onClick={() => {
          refuserMesure();
          setRefuse(true);
        }}
      >
        Ne pas mesurer ma visite avec Vercel
      </button>
    </p>
  );
}
