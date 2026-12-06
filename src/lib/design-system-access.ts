/** Le catalogue interne n'est servi que par la préprod locale, jamais sur Vercel. */
export function designSystemLocal(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL || (env.VERCEL_ENV && env.VERCEL_ENV !== "development")) return false;
  return env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321"
    || env.NEXT_PUBLIC_SUPABASE_URL === "http://localhost:54321";
}
