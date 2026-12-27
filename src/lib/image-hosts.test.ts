import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";

/**
 * `hoteOptimisable` doit accepter exactement ce que `images.remotePatterns`
 * accepte (next.config.mjs consomme la même liste) : une URL acceptée ici mais
 * refusée par Next donnerait une image cassée au lieu du repli en <img> brut.
 *
 * Les hôtes Supabase sont injectés via `SUPABASE_IMAGE_HOSTS` pour les tests,
 * sans référencer de vrai projet dans le code source public.
 */

const HOTE_TEST_SUPABASE = "projet-test.supabase.co";

async function importerModule() {
  vi.resetModules();
  return import("./image-hosts.mjs");
}

describe("hoteOptimisable", () => {
  beforeEach(() => {
    process.env.SUPABASE_IMAGE_HOSTS = HOTE_TEST_SUPABASE;
  });

  afterEach(() => {
    delete process.env.SUPABASE_IMAGE_HOSTS;
    vi.resetModules();
  });

  it("accepte le stockage Supabase configuré via SUPABASE_IMAGE_HOSTS", async () => {
    const { hoteOptimisable } = await importerModule();
    expect(
      hoteOptimisable(
        `https://${HOTE_TEST_SUPABASE}/storage/v1/object/public/avatars/abc/avatar.jpg`
      )
    ).toBe(true);
    expect(
      hoteOptimisable(
        `https://${HOTE_TEST_SUPABASE}/storage/v1/object/public/avatars/abc/avatar.jpg?v=1`
      )
    ).toBe(true);
  });

  it("refuse un chemin Supabase hors du stockage public", async () => {
    const { hoteOptimisable } = await importerModule();
    expect(hoteOptimisable(`https://${HOTE_TEST_SUPABASE}/auth/v1/user`)).toBe(false);
  });

  it("accepte les CDN des identités OAuth", async () => {
    const { hoteOptimisable } = await importerModule();
    expect(hoteOptimisable("https://lh3.googleusercontent.com/a/ACg8ocL8=s96-c")).toBe(true);
    expect(hoteOptimisable("https://platform-lookaside.fbsbx.com/platform/profilepic/")).toBe(true);
    expect(hoteOptimisable("https://scontent-cdg4-1.xx.fbcdn.net/v/t1.jpg")).toBe(true);
    expect(hoteOptimisable("https://pbs.twimg.com/profile_images/1/photo.jpg")).toBe(true);
    expect(hoteOptimisable("https://abs.twimg.com/sticky/default_profile_images/default.png")).toBe(true);
  });

  it("refuse un hôte inconnu, le HTTP non chiffré et une URL invalide", async () => {
    const { hoteOptimisable } = await importerModule();
    expect(hoteOptimisable("https://exemple-inconnu.fr/photo.jpg")).toBe(false);
    expect(hoteOptimisable("http://lh3.googleusercontent.com/a")).toBe(false);
    expect(hoteOptimisable("pas-une-url")).toBe(false);
  });

  it("ne se laisse pas abuser par un domaine sosie", async () => {
    const { hoteOptimisable } = await importerModule();
    // Un domaine attaquant contenant la chaîne "supabase.co" ne doit pas passer.
    expect(hoteOptimisable("https://evil-supabase.co.attaquant.fr/storage/v1/object/public/x")).toBe(
      false
    );
  });

  it("refuse un projet Supabase non configuré (faille M4)", async () => {
    // Sans SUPABASE_IMAGE_HOSTS configuré pour ce projet, un projet tiers ne
    // peut pas abuser de l'optimiseur d'images comme proxy ouvert.
    delete process.env.SUPABASE_IMAGE_HOSTS;
    const { hoteOptimisable } = await importerModule();
    expect(
      hoteOptimisable("https://projet-attaquant.supabase.co/storage/v1/object/public/x/huge.png")
    ).toBe(false);
  });

  it("n'expose que des motifs en https", async () => {
    const { HOTES_IMAGES_DISTANTES } = await importerModule();
    for (const h of HOTES_IMAGES_DISTANTES as { protocol: string }[]) {
      expect(h.protocol).toBe("https");
    }
  });
});
