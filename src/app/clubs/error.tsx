"use client";
export default function ErreurClubs({reset}:{reset:()=>void}){return <div><h1>Clubs de tennis</h1><p role="alert">Les informations sont momentanément indisponibles.</p><button className="pill" onClick={reset}>Réessayer</button></div>;}
