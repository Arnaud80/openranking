import { LoginForm } from "@/components/login-form";
import { IS_INDEXABLE } from "@/lib/seo";

/**
 * Server Component minimal (comme `/signup`, cf. CLAUDE.md) : seul son rôle
 * est de résoudre `IS_INDEXABLE` (même condition que le badge PRÉPROD du
 * layout, `process.env.VERCEL_ENV === "production"`) côté serveur — un
 * Client Component ne peut pas lire cette variable de façon fiable
 * (non préfixée `NEXT_PUBLIC_`, donc absente du bundle navigateur) — et de la
 * transmettre à `LoginForm` pour désactiver Facebook ("bientôt disponible")
 * uniquement en production, tout en le laissant fonctionnel en préprod.
 */
export default function LoginPage() {
  return <LoginForm facebookArriveBientot={IS_INDEXABLE} />;
}
