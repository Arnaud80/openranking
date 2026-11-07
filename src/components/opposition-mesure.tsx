"use client";

import { useEffect, useState } from "react";
import { accepterMesure, mesureRefusee, refuserMesure } from "@/lib/mesure-audience";

/** Lien d'opposition à la mesure d'audience, sur cet appareil seulement. */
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
        Vos visites sur cet appareil ne sont pas mesurées.{" "}
        <button
          type="button"
          className="btn-link"
          onClick={() => {
            accepterMesure();
            setRefuse(false);
          }}
        >
          Mesurer à nouveau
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
        Ne pas mesurer ma visite
      </button>
    </p>
  );
}
