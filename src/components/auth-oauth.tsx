"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Provider } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { cheminInterneSur } from "@/lib/safe-redirect";
import { BadgeDerniereMethode, useDerniereMethode } from "@/components/derniere-methode-auth";

// Facebook n'est rendu que lorsqu'il est cliquable : en production le bouton
// disparaît. X (OAuth 2.0, identifiant `x`) est proposé partout.
const providers = ["google", "facebook", "x"] as const;
type FournisseurOAuth = (typeof providers)[number];

/** Libellés distincts : la consigne Google est « Sign in » sur la connexion
 * et « Sign up » sur l'inscription quand les deux pages sont séparées.
 * « Continuer avec » est réservé à un écran unique qui fait les deux. */
const libelles = {
  connexion: {
    google: "Se connecter avec Google",
    facebook: "Se connecter avec Facebook",
    x: "Se connecter avec X",
  },
  inscription: {
    google: "S'inscrire avec Google",
    facebook: "S'inscrire avec Facebook",
    x: "S'inscrire avec X",
  },
} as const;

function lireNext(): string {
  if (typeof window === "undefined") return "/";
  return cheminInterneSur(new URLSearchParams(window.location.search).get("next"));
}

/** supabase-js 2.45 type encore `twitter` (OAuth 1.0a). GoTrue attend `x`. */
function providerSupabase(id: FournisseurOAuth): Provider {
  return id as Provider;
}

function LogoGoogle() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.707c-.18-.54-.282-1.117-.282-1.707s.102-1.167.282-1.707V4.961H.957C.347 6.175 0 7.55 0 9s.348 2.825.957 4.039l3.007-2.332z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.961L3.964 7.293C4.672 5.163 6.656 3.58 9 3.58z"
      />
    </svg>
  );
}

function LogoFacebook() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M18 9a9 9 0 1 0-10.406 8.89v-6.29H5.31V9h2.284V7.017c0-2.256 1.343-3.501 3.4-3.501.984 0 2.014.176 2.014.176v2.215h-1.135c-1.118 0-1.466.694-1.466 1.406V9h2.496l-.399 2.6h-2.097v6.29A9.003 9.003 0 0 0 18 9z"
      />
    </svg>
  );
}

function LogoX() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117z"
      />
    </svg>
  );
}

function logo(id: FournisseurOAuth) {
  if (id === "google") return <LogoGoogle />;
  if (id === "facebook") return <LogoFacebook />;
  return <LogoX />;
}

/**
 * Google, Facebook (quand il est cliquable) et X créent le compte s'il
 * n'existe pas : `signInWithOAuth` est le même geste pour l'inscription et
 * la connexion. `invitation` rappelle qu'une invitation ne se réclame qu'avec
 * l'adresse qui a reçu le lien.
 */
export function AuthOAuth({
  facebookArriveBientot,
  invitation = false,
  intention,
  marquerDerniere = true,
}: {
  facebookArriveBientot: boolean;
  invitation?: boolean;
  intention: keyof typeof libelles;
  /** La pastille « Dernière utilisée » ne concerne que la connexion. */
  marquerDerniere?: boolean;
}) {
  const supabase = createClient();
  const derniere = useDerniereMethode();
  const [enCours, setEnCours] = useState<FournisseurOAuth | null>(null);
  const visibles = providers.filter((id) => !(id === "facebook" && facebookArriveBientot));

  async function handleLogin(provider: FournisseurOAuth) {
    setEnCours(provider);
    try {
      await supabase.auth.signInWithOAuth({
        provider: providerSupabase(provider),
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(lireNext())}`,
        },
      });
    } catch {
      setEnCours(null);
    }
  }

  return (
    <div className="auth-oauth">
      {invitation && (
        <p className="text-note">
          Pour une invitation, utilisez la même adresse que celle qui a reçu le lien.
        </p>
      )}
      {visibles.map((id) => (
        <div key={id} className="auth-choix">
          <button
            type="button"
            className="btn-oauth"
            onClick={() => handleLogin(id)}
            disabled={enCours !== null}
            aria-busy={enCours === id}
          >
            {enCours === id ? <span className="spinner" aria-hidden="true" /> : logo(id)}
            {libelles[intention][id]}
          </button>
          <BadgeDerniereMethode visible={marquerDerniere && derniere === id} />
        </div>
      ))}
    </div>
  );
}

function AuthOAuthDepuisUrl({ facebookArriveBientot }: { facebookArriveBientot: boolean }) {
  const searchParams = useSearchParams();
  const next = cheminInterneSur(searchParams.get("next"));
  return (
    <AuthOAuth
      facebookArriveBientot={facebookArriveBientot}
      invitation={next.startsWith("/i/")}
      intention="connexion"
    />
  );
}

/** Variante `/login` : le `?next=` n'est connu que dans le navigateur. */
export function AuthOAuthLogin({ facebookArriveBientot }: { facebookArriveBientot: boolean }) {
  return (
    <Suspense
      fallback={<AuthOAuth facebookArriveBientot={facebookArriveBientot} intention="connexion" />}
    >
      <AuthOAuthDepuisUrl facebookArriveBientot={facebookArriveBientot} />
    </Suspense>
  );
}
