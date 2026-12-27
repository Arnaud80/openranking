import { describe, expect, it, vi } from "vitest";
import { createPlayerProfileCache } from "./player-profile-cache";

describe("createPlayerProfileCache", () => {
  it("déduplique les lectures concurrentes puis conserve le profil", async () => {
    let resolveFetch!: (profile: { nom: string } | null) => void;
    const fetchProfile = vi.fn(
      (_userId: string) =>
        new Promise<{ nom: string } | null>((resolve) => {
          resolveFetch = resolve;
        })
    );
    const cache = createPlayerProfileCache(fetchProfile);

    const first = cache.fetchCached("user-1");
    const second = cache.fetchCached("user-1");
    expect(fetchProfile).toHaveBeenCalledTimes(1);

    resolveFetch({ nom: "Ada" });
    await expect(first).resolves.toEqual({ nom: "Ada" });
    await expect(second).resolves.toEqual({ nom: "Ada" });
    await expect(cache.fetchCached("user-1")).resolves.toEqual({ nom: "Ada" });
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });

  it("retire la promesse rejetée et réessaie à la lecture suivante", async () => {
    let attempts = 0;
    const fetchProfile = vi.fn(async (_userId: string) => {
      attempts += 1;
      if (attempts === 1) throw new Error("réseau indisponible");
      return { nom: "Ada" };
    });
    const cache = createPlayerProfileCache(fetchProfile);

    await expect(cache.fetchCached("user-1")).rejects.toThrow("réseau indisponible");
    await expect(cache.fetchCached("user-1")).resolves.toEqual({ nom: "Ada" });
    expect(fetchProfile).toHaveBeenCalledTimes(2);
  });

  it("conserve aussi un profil null", async () => {
    const fetchProfile = vi.fn(async (_userId: string) => null);
    const cache = createPlayerProfileCache<{ nom: string }>(fetchProfile);

    await expect(cache.fetchCached("user-1")).resolves.toBeNull();
    await expect(cache.fetchCached("user-1")).resolves.toBeNull();
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });

  it("permet d'invalider un profil après une action métier", async () => {
    let version = 0;
    const fetchProfile = vi.fn(async (_userId: string) => ({ nom: `Ada ${++version}` }));
    const cache = createPlayerProfileCache(fetchProfile);

    await expect(cache.fetchCached("user-1")).resolves.toEqual({ nom: "Ada 1" });
    cache.invalidate("user-1");
    await expect(cache.fetchCached("user-1")).resolves.toEqual({ nom: "Ada 2" });
    expect(fetchProfile).toHaveBeenCalledTimes(2);
  });
});
