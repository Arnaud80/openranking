import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/031_joueur_activite.sql", "utf8");
const schema = readFileSync("supabase/schema.sql", "utf8");

describe("get_joueur_activite", () => {
  it("expose l'inscription et la dernière connexion, pas un compte supprimé", () => {
    for (const source of [migration, schema]) {
      expect(source).toContain("function public.get_joueur_activite(p_user_id uuid)");
      expect(source).toContain("security definer");
      expect(source).toContain("u.created_at");
      expect(source).toContain("a.last_sign_in_at");
      expect(source).toContain("auth.sessions");
      expect(source).toContain("u.is_deleted = false");
      expect(source).not.toContain("greatest(");
    }
  });

  it("reste une lecture publique, pas une fonction d'écriture fermée à anon", () => {
    expect(migration).toContain(
      "grant execute on function public.get_joueur_activite(uuid) to anon, authenticated, service_role"
    );
    expect(migration).not.toMatch(/revoke execute on function public\.get_joueur_activite/i);
  });
});
