import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DELAI_SANS_MATCH_MOIS_DEFAUT, lireDelaiSansMatchMois, matchCompteCommeJoue } from "./inactivite";

describe("matchCompteCommeJoue", () => {
  it("ignore un match planifié ou annulé sans score", () => {
    expect(matchCompteCommeJoue("en_attente", null)).toBe(false);
    expect(matchCompteCommeJoue("annule", null)).toBe(false);
  });

  it("retient un score saisi, même si le match a ensuite été annulé", () => {
    expect(matchCompteCommeJoue("en_attente", "6-4 6-3")).toBe(true);
    expect(matchCompteCommeJoue("annule", "6-2 2-0")).toBe(true);
  });

  it("retient un résultat validé, contesté ou contre-proposé", () => {
    expect(matchCompteCommeJoue("valide", null)).toBe(true);
    expect(matchCompteCommeJoue("valide_auto", null)).toBe(true);
    expect(matchCompteCommeJoue("litige", null)).toBe(true);
    expect(matchCompteCommeJoue("contre_proposition", null)).toBe(true);
  });
});

describe("lireDelaiSansMatchMois", () => {
  function client(valeur: unknown) {
    return createClient("http://localhost:54321", "test", {
      auth: { persistSession: false },
      global: {
        fetch: async () => Response.json(valeur === undefined ? [] : [{ valeur }]),
      },
    });
  }

  it("lit le réglage entier", async () => {
    await expect(lireDelaiSansMatchMois(client(3))).resolves.toBe(3);
  });

  it("retombe sur le défaut si le réglage manque ou n'est pas un entier positif", async () => {
    await expect(lireDelaiSansMatchMois(client(undefined))).resolves.toBe(DELAI_SANS_MATCH_MOIS_DEFAUT);
    await expect(lireDelaiSansMatchMois(client("trois"))).resolves.toBe(DELAI_SANS_MATCH_MOIS_DEFAUT);
    await expect(lireDelaiSansMatchMois(client(-1))).resolves.toBe(DELAI_SANS_MATCH_MOIS_DEFAUT);
  });
});

describe("réglage SQL", () => {
  it("sème la même durée que le défaut TypeScript", () => {
    const migration = readFileSync("supabase/migrations/028_sortie_classement_et_tournois_vides.sql", "utf8");
    expect(migration).toContain(`'delai_sans_match_mois', '${DELAI_SANS_MATCH_MOIS_DEFAUT}'`);
    expect(migration).toContain("score_propose is not null");
    expect(migration).toContain("'valide', 'valide_auto', 'litige', 'contre_proposition'");
  });

  it("prolonge le délai jusqu'à la dernière demande de défi, envoyée ou reçue", () => {
    const migration = readFileSync(
      "supabase/migrations/030_compte_fantome_derniere_demande.sql",
      "utf8"
    );
    expect(migration).toContain("c.challenger_id = u.id");
    expect(migration).toContain("c.opponent_id = u.id");
    expect(migration).toContain("c.created_at > now() - d.duree");
    expect(migration).toContain("u.created_at <= now() - d.duree");
    expect(migration).toContain("challenges_challenger_created_idx");
    expect(migration).toContain("challenges_opponent_created_idx");
  });
});
