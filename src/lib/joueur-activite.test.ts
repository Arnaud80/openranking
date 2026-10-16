import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/031_joueur_activite.sql", "utf8");
const schema = readFileSync("supabase/schema.sql", "utf8");

/** Corps de la fonction : `greatest` est interdit ici, pas dans le reste du schéma. */
function corpsGetJoueurActivite(source: string): string {
  const debut = source.indexOf("function public.get_joueur_activite(p_user_id uuid)");
  const fin = source.indexOf("$$;", debut);
  return source.slice(debut, fin);
}

describe("get_joueur_activite", () => {
  it("expose l'inscription et la dernière connexion, pas un compte supprimé", () => {
    for (const source of [migration, schema]) {
      const corps = corpsGetJoueurActivite(source);
      expect(corps).toContain("function public.get_joueur_activite(p_user_id uuid)");
      expect(corps).toContain("security definer");
      expect(corps).toContain("u.created_at");
      expect(corps).toContain("a.last_sign_in_at");
      expect(corps).toContain("auth.sessions");
      expect(corps).toContain("u.is_deleted = false");
      expect(corps).not.toContain("greatest(");
    }
  });

  it("reste une lecture publique, pas une fonction d'écriture fermée à anon", () => {
    expect(migration).toContain(
      "grant execute on function public.get_joueur_activite(uuid) to anon, authenticated, service_role"
    );
    expect(migration).not.toMatch(/revoke execute on function public\.get_joueur_activite/i);
  });
});
