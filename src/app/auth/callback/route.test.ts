import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      if (value) jar.set(name, value);
      else jar.delete(name);
    },
  }),
}));
vi.mock("@/lib/lieu-joueur", () => ({ ecrireLieuDuJoueur: vi.fn() }));

afterEach(() => {
  jar.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("échange le code PKCE avec le client SSR et protège la redirection du cache", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://local.example.org");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
  const key = "sb-local-auth-token";
  const verifier = "v".repeat(48);
  jar.set(key + "-code-verifier", "base64-" + Buffer.from(JSON.stringify(verifier)).toString("base64url"));
  const user = { id: "local", user_metadata: {} };
  const fetchMock = vi.fn(async (input: string | Request, options?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.pathname === "/auth/v1/token") {
      const body = JSON.parse(String(options?.body));
      if (body.code_verifier !== verifier || body.auth_code !== "code-local") return new Response(null, { status: 400 });
      return Response.json({ user, access_token: "local", refresh_token: "test", expires_in: 3600, token_type: "bearer" });
    }
    if (url.pathname === "/auth/v1/user") return Response.json(user);
    if (url.pathname === "/rest/v1/users") {
      return Response.json([{ prenom: "Test", nom: "Local", sexe: "F", ancre_geo: "club" }]);
    }
    throw new Error("Appel inattendu");
  });
  vi.stubGlobal("fetch", fetchMock);
  const response = await GET(new Request("https://example.org/auth/callback?code=code-local&next=/clubs"));
  expect(response.headers.get("location")).toBe("https://example.org/clubs");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("pragma")).toBe("no-cache");
  expect(jar.has(key)).toBe(true);
  expect(jar.has(key + "-code-verifier")).toBe(false);
});

it("ne met pas en cache un retour sans code", async () => {
  const response = await GET(new Request("https://example.org/auth/callback"));
  expect(response.headers.get("location")).toBe("https://example.org/login?error=auth_callback_failed");
  expect(response.headers.get("cache-control")).toContain("no-store");
});
