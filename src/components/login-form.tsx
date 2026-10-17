"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cheminInterneSur } from "@/lib/safe-redirect";
import { AuthOAuthLogin } from "@/components/auth-oauth";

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
  return <Link href={href}>Créer un compte avec un email</Link>;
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
  return cheminInterneSur(new URLSearchParams(window.location.search).get("next"));
}

/**
 * `facebookArriveBientot` (cf. `src/app/login/page.tsx`, `IS_INDEXABLE`) :
 * en production Facebook n'est pas rendu. En préprod le bouton reste
 * cliquable, même phrase que Google — le compte est créé s'il n'existe pas.
 */
export function LoginForm({ facebookArriveBientot }: { facebookArriveBientot: boolean }) {
  const supabase = createClient();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
      <h1>Rejoindre Openranking</h1>
      <p className="auth-lead">
        Un clic avec Google crée votre compte s&apos;il n&apos;existe pas encore. Vous indiquerez
        ensuite votre club ou votre ville.
      </p>
      <Suspense fallback={null}>
        <CallbackError />
      </Suspense>

      <AuthOAuthLogin facebookArriveBientot={facebookArriveBientot} />

      <p className="auth-sep">ou avec un email</p>

      <form
        id="email"
        onSubmit={handlePasswordLogin}
        style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 320 }}
      >
        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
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
      <p style={{ marginTop: "0.75rem" }}>
        Pas de compte Google ?{" "}
        <Suspense fallback={<Link href="/signup">Créer un compte avec un email</Link>}>
          <LienSignup />
        </Suspense>
      </p>
    </div>
  );
}
