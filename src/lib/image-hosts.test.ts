import { describe, expect, it } from "vitest";
import { hoteOptimisable, HOTES_IMAGES_DISTANTES } from "./image-hosts.mjs";

/**
 * `hoteOptimisable` doit accepter exactement ce que `images.remotePatterns`
 * accepte (next.config.mjs consomme la même liste) : une URL acceptée ici mais
 * refusée par Next donnerait une image cassée au lieu du repli en <img> brut.
 */
describe("hoteOptimisable", () => {
  it("accepte le stockage Supabase des deux projets (préprod et prod)", () => {
    expect(
      hoteOptimisable(
        "https://dldrcvloqomuyovbwcem.supabase.co/storage/v1/object/public/avatars/abc/avatar.jpg"
      )
    ).toBe(true);
    expect(
      hoteOptimisable(
        "https://uydypocljqfjrloupiea.supabase.co/storage/v1/object/public/avatars/abc/avatar.jpg?v=1"
      )
    ).toBe(true);
  });

  it("refuse un chemin Supabase hors du stockage public", () => {
    expect(hoteOptimisable("https://dldrcvloqomuyovbwcem.supabase.co/auth/v1/user")).toBe(false);
  });

  it("accepte les CDN des identités OAuth", () => {
    expect(hoteOptimisable("https://lh3.googleusercontent.com/a/ACg8ocL8=s96-c")).toBe(true);
    expect(hoteOptimisable("https://platform-lookaside.fbsbx.com/platform/profilepic/")).toBe(true);
    expect(hoteOptimisable("https://scontent-cdg4-1.xx.fbcdn.net/v/t1.jpg")).toBe(true);
    expect(hoteOptimisable("https://pbs.twimg.com/profile_images/1/photo.jpg")).toBe(true);
    expect(hoteOptimisable("https://abs.twimg.com/sticky/default_profile_images/default.png")).toBe(true);
  });

  it("refuse un hôte inconnu, le HTTP non chiffré et une URL invalide", () => {
    expect(hoteOptimisable("https://exemple-inconnu.fr/photo.jpg")).toBe(false);
    expect(hoteOptimisable("http://lh3.googleusercontent.com/a")).toBe(false);
    expect(hoteOptimisable("pas-une-url")).toBe(false);
  });

  it("ne se laisse pas abuser par un domaine sosie", () => {
    // Un domaine attaquant contenant la chaîne "supabase.co" ne doit pas passer.
    expect(hoteOptimisable("https://evil-supabase.co.attaquant.fr/storage/v1/object/public/x")).toBe(
      false
    );
  });

  it("refuse un autre projet Supabase que les deux nôtres (faille M4)", () => {
    // Les hôtes Supabase sont désormais épinglés (préprod + prod), plus de
    // joker "**.supabase.co" : un projet tiers ne peut plus abuser de
    // l'optimiseur d'images comme proxy ouvert.
    expect(
      hoteOptimisable("https://projetattaquant.supabase.co/storage/v1/object/public/x/huge.png")
    ).toBe(false);
  });

  it("n'expose que des motifs en https", () => {
    for (const h of HOTES_IMAGES_DISTANTES as { protocol: string }[]) {
      expect(h.protocol).toBe("https");
    }
  });
});
