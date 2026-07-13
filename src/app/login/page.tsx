"use client";

import { createClient } from "@/lib/supabase/client";

const providers = [
  { id: "google", label: "Continuer avec Google" },
  { id: "facebook", label: "Continuer avec Facebook" },
  { id: "twitter", label: "Continuer avec X" },
] as const;

export default function LoginPage() {
  const supabase = createClient();

  async function handleLogin(provider: "google" | "facebook" | "twitter") {
    await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
  }

  return (
    <div>
      <h1>Connexion</h1>
      <p>Choisissez votre méthode de connexion :</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", maxWidth: 320 }}>
        {providers.map((p) => (
          <button key={p.id} className="btn-primary" onClick={() => handleLogin(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
