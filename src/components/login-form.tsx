"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cheminInterneSur } from "@/lib/safe-redirect";

// X reste retiré temporairement (demande produit) — le handler handleLogin()
// gère toujours ce provider, il suffit de le remettre ici. Facebook a été
// réactivé le 03/08/2026 une fois l'app Facebook configurée côté Meta for
// Developers + Supabase Auth (cf. AGENTS.md/README pour la config).
const providers = [
  { id: "google", label: "Continuer avec Google" },
  { id: "facebook", label: "Continuer avec Facebook" },
] as const;

function traduireErreurSupabase(message: string): string {
  if (message.includes("Invalid login credentials")) {
    return "Email ou mot de passe incorrect.";
  }
  if (message.includes("Email not confirmed")) {
    return "Cette adresse email n'a pas encore été confirmée. Vérifiez votre boîte mail.";
  }
  return `Erreur : ${message}`;
}

function LienSignup() {
  const searchParams = useSearchParams();
  const next = cheminInterneSur(searchParams.get("next"));
  const href = next !== "/" ? `/signup?next=${encodeURIComponent(next)}` : "/signup";
  return <Link href={href}>Créer un compte</Link>;
}

function CallbackError() {
  const searchParams = useSearchParams();
  if (searchParams.get("error") !== "auth_callback_failed") {
    return null;
  }
  return <p style={{ color: "var(--down)" }}>La confirmation a échoué, réessayez.</p>;
}

/** Lu directement depuis window.location (plutôt que useSearchParams) pour
 * ne pas exiger de boundary Suspense supplémentaire sur toute la page —
 * uniquement utilisé dans des handlers déclenchés côté client. */
function lireNext(): string {
  if (typeof window === "undefined") return "/";
  // Validé : seul un chemin interne est accepté (cf. faille M1, open redirect).
  // Un `?next=https://evil.com` non filtré déclencherait une navigation dure
  // hors du site après une connexion réussie sur le vrai domaine.
  return cheminInterneSur(new URLSearchParams(window.location.search).get("next"));
}

/**
 * `facebookArriveBientot` (cf. `src/app/login/page.tsx`, `IS_INDEXABLE`) :
 * demande produit du 2026-09-13 — Facebook reste fonctionnel en préprod (pour
 * continuer les tests/la config Meta) mais s'affiche désactivé avec un
 * libellé "bientôt disponible" en production, sans supprimer le bouton ni le
 * retirer de `providers` (qui contrôle uniquement quels boutons existent,
 * cf. AGENTS.md — pas s'ils sont cliquables). Repasser ce booléen à `false`
 * (ou retirer la prop) le jour où la mise en production est validée.
 */
export function LoginForm({ facebookArriveBientot }: { facebookArriveBientot: boolean }) {
  const supabase = createClient();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(provider: "google" | "facebook" | "twitter") {
    await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(lireNext())}`,
      },
    });
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(traduireErreurSupabase(signInError.message));
        return;
      }
      router.push(lireNext());
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1>Connexion</h1>
      <Suspense fallback={null}>
        <CallbackError />
      </Suspense>

      <form
        onSubmit={handlePasswordLogin}
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 320 }}
      >
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <label htmlFor="password">Mot de passe</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {error && <p style={{ color: "var(--down)" }}>{error}</p>}

        <button className="btn-primary" type="submit" disabled={loading}>
          {loading ? "Connexion en cours…" : "Se connecter"}
        </button>
      </form>
      <p style={{ marginTop: "0.5rem" }}>
        Pas encore de compte ?{" "}
        <Suspense fallback={<Link href="/signup">Créer un compte</Link>}>
          <LienSignup />
        </Suspense>
      </p>

      <p style={{ marginTop: "1.5rem" }}>Ou choisissez votre méthode de connexion :</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 320 }}>
        {providers.map((p) => {
          const desactive = p.id === "facebook" && facebookArriveBientot;
          return (
            <button
              key={p.id}
              className="btn-primary"
              onClick={() => handleLogin(p.id)}
              disabled={desactive}
              title={desactive ? "Arrive bientôt" : undefined}
            >
              {desactive ? `${p.label} (bientôt disponible)` : p.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
