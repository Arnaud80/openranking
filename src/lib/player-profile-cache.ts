/**
 * Cache mémoire d'une carte joueur : déduplique les lectures concurrentes et
 * conserve les profils déjà lus. Une erreur n'est jamais mise en cache : la
 * promesse en échec est retirée pour permettre une nouvelle tentative.
 */
export function createPlayerProfileCache<T>(
  fetchProfile: (userId: string) => Promise<T | null>
) {
  const profileCache = new Map<string, T | null>();
  const inFlight = new Map<string, Promise<T | null>>();

  function fetchCached(userId: string): Promise<T | null> {
    if (profileCache.has(userId)) return Promise.resolve(profileCache.get(userId)!);
    const pending = inFlight.get(userId);
    if (pending) return pending;

    const promise = fetchProfile(userId).then(
      (profile) => {
        profileCache.set(userId, profile);
        inFlight.delete(userId);
        return profile;
      },
      (error: unknown) => {
        inFlight.delete(userId);
        throw error;
      }
    );
    inFlight.set(userId, promise);
    return promise;
  }

  function invalidate(userId: string): void {
    profileCache.delete(userId);
  }

  return { fetchCached, invalidate };
}
